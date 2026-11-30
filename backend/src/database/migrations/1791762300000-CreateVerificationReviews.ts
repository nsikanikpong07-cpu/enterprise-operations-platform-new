import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateVerificationReviews1791762300000 implements MigrationInterface {
  name = 'CreateVerificationReviews1791762300000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS vendor.verification_reviews (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        verification_case_id uuid NOT NULL REFERENCES vendor.verification_cases(id) ON DELETE CASCADE,
        reviewer_user_id uuid NOT NULL REFERENCES iam.users(id),
        decision varchar(30) NOT NULL CHECK (decision IN ('approved', 'rejected', 'requires_changes')),
        comments text,
        reviewed_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_verification_reviews_case_time ON vendor.verification_reviews (verification_case_id, reviewed_at DESC)`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX IF EXISTS vendor.idx_verification_reviews_case_time');
    await queryRunner.query('DROP TABLE IF EXISTS vendor.verification_reviews');
  }
}
