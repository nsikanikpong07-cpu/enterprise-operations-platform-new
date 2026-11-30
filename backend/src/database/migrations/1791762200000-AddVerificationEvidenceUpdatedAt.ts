import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddVerificationEvidenceUpdatedAt1791762200000 implements MigrationInterface {
  name = 'AddVerificationEvidenceUpdatedAt1791762200000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE vendor.verification_evidence
      ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now()
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE vendor.verification_evidence
      DROP COLUMN IF EXISTS updated_at
    `);
  }
}
