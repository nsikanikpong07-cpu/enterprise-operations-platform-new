import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DataSource } from 'typeorm';
import { AuditWriterService } from '../../audit/providers/audit-writer.service.js';
import {
  CreateRiskAssessmentDto,
  OpenVerificationCaseDto,
  UpdateVerificationCaseDto,
} from '../dto/vendor.dto.js';
import { SupplierRiskAssessment } from '../entities/supplier-risk-assessment.entity.js';
import { SupplierDocument } from '../entities/supplier-document.entity.js';
import { VerificationCheck } from '../entities/verification-check.entity.js';
import { VerificationCase } from '../entities/verification-case.entity.js';

@Injectable()
export class VerificationService {
  constructor(
    @InjectRepository(VerificationCase)
    private readonly cases: Repository<VerificationCase>,
    @InjectRepository(SupplierRiskAssessment)
    private readonly riskAssessments: Repository<SupplierRiskAssessment>,
    private readonly dataSource: DataSource,
    private readonly audit: AuditWriterService,
  ) {}

  openCase(dto: OpenVerificationCaseDto): Promise<VerificationCase> {
    const { companyProfileId, openedById, ...rest } = dto;
    return this.cases.save(
      this.cases.create({
        ...rest,
        companyProfile: { id: companyProfileId },
        openedBy: { id: openedById },
      }),
    );
  }

  casesForProfile(profileId: string): Promise<VerificationCase[]> {
    return this.cases.find({
      where: { companyProfile: { id: profileId } },
      relations: { openedBy: true },
    });
  }

  async queueCases() {
    return this.cases.find({
      where: [{ status: 'open' }, { status: 'in_progress' }],
      relations: { openedBy: true, supplier: true, assignedReviewer: true },
      order: { openedAt: 'ASC', id: 'ASC' },
    });
  }

  async takeCase(id: string, reviewerId: string) {
    const claimed = await this.dataSource.transaction(async (manager) => {
      const result = await manager.query(
        `UPDATE vendor.verification_cases
         SET status = 'in_progress', assigned_reviewer_id = $2, updated_at = NOW()
         WHERE id = $1 AND status = 'open' AND assigned_reviewer_id IS NULL
         RETURNING id`,
        [id, reviewerId],
      );
      if (!result.length) return false;
      await this.audit.write(manager, {
        action: 'supplier.verification.case_taken',
        entityType: 'verification_case',
        entityId: id,
        actorId: reviewerId,
        newValues: { status: 'in_progress' },
      });
      return true;
    });
    if (!claimed) {
      const existing = await this.findCase(id);
      if (existing.status === 'in_progress' && existing.assignedReviewer?.id === reviewerId) return existing;
      if (existing.status === 'open') throw new ConflictException('Another reviewer has already taken this case.');
      throw new ConflictException('This case is no longer waiting for review.');
    }
    return this.findCase(id);
  }

  async findCase(id: string): Promise<VerificationCase> {
    const vCase = await this.cases.findOne({
      where: { id },
      relations: { openedBy: true, companyProfile: { supplier: true }, supplier: true, assignedReviewer: true },
    });
    if (!vCase)
      throw new NotFoundException(`VerificationCase ${id} not found`);
    return vCase;
  }

  async updateCase(
    id: string,
    dto: UpdateVerificationCaseDto,
    reviewerId: string,
  ): Promise<VerificationCase> {
    const decision = dto.reviewDecision ?? (dto.status === 'approved' || dto.status === 'rejected' ? dto.status : undefined);
    if (!decision) throw new BadRequestException('Choose approve, reject, or request changes.');
    if (decision === 'requires_changes' && !dto.reviewerNote?.trim())
      throw new BadRequestException('Add a note explaining what the supplier needs to correct.');

    return this.dataSource.transaction(async (manager) => {
      const cases = manager.getRepository(VerificationCase);
      const lockedRows = await manager.query(
        'SELECT status, assigned_reviewer_id FROM vendor.verification_cases WHERE id = $1 FOR UPDATE',
        [id],
      ) as Array<{ status: string; assigned_reviewer_id: string | null }>;
      if (!lockedRows.length) throw new NotFoundException(`VerificationCase ${id} not found`);
      if (lockedRows[0].status !== 'in_progress' || !lockedRows[0].assigned_reviewer_id)
        throw new ConflictException('Take this case from the verification queue before deciding it.');
      if (lockedRows[0].assigned_reviewer_id !== reviewerId)
        throw new ForbiddenException('Only the reviewer assigned to this case can decide it.');
      const vCase = await cases.findOne({
        where: { id },
        relations: { openedBy: true, companyProfile: { supplier: true }, supplier: true, assignedReviewer: true },
      });
      if (!vCase) throw new NotFoundException(`VerificationCase ${id} not found`);
      if (vCase.status !== 'in_progress' || !vCase.assignedReviewer)
        throw new ConflictException('Take this case from the verification queue before deciding it.');
      if (vCase.assignedReviewer.id !== reviewerId)
        throw new ForbiddenException('Only the reviewer assigned to this case can decide it.');
      if (decision === 'approved' && vCase.expiresAt && new Date(vCase.expiresAt).getTime() <= Date.now())
        throw new BadRequestException('The verification expiry date must be in the future.');

      const now = new Date();
      vCase.status = decision === 'requires_changes' ? 'cancelled' : decision;
      vCase.verifiedById = decision === 'approved' ? reviewerId : null;
      vCase.decisionSource = decision === 'requires_changes' ? 'manual_changes' : 'manual';
      vCase.completedAt = now;
      const saved = await cases.save(vCase);

      const checks = manager.getRepository(VerificationCheck);
      await checks.update(
        { verificationCase: { id } },
        {
          status: decision === 'approved' ? 'passed' : decision === 'rejected' ? 'failed' : 'pending',
          checkedBy: { id: reviewerId },
          checkedAt: now,
        },
      );
      const supplierId = vCase.supplier?.id ?? vCase.companyProfile?.supplier?.id;
      if (supplierId) await manager.getRepository(SupplierDocument).update(
        { supplier: { id: supplierId }, documentType: 'CAC registration certificate' },
        { status: decision === 'approved' ? 'valid' : 'rejected' },
      );
      await manager.query(
        `INSERT INTO vendor.verification_reviews
          (verification_case_id, reviewer_user_id, decision, comments, reviewed_at)
         VALUES ($1, $2, $3, $4, $5)`,
        [id, reviewerId, decision, dto.reviewerNote?.trim() || null, now],
      );
      await this.audit.write(manager, {
        action: 'supplier.verification.case_decided',
        entityType: 'verification_case',
        entityId: id,
        actorId: reviewerId,
        oldValues: { status: 'in_progress' },
        newValues: { status: vCase.status, changedFields: ['review_decision'] },
      });
      return saved;
    });
  }

  assess(dto: CreateRiskAssessmentDto): Promise<SupplierRiskAssessment> {
    const { verificationCaseId, assessedById, ...rest } = dto;
    return this.riskAssessments.save(
      this.riskAssessments.create({
        ...rest,
        verificationCase: { id: verificationCaseId },
        assessedBy: { id: assessedById },
      }),
    );
  }

  assessmentsForCase(caseId: string): Promise<SupplierRiskAssessment[]> {
    return this.riskAssessments.find({
      where: { verificationCase: { id: caseId } },
      relations: { assessedBy: true },
    });
  }
}
