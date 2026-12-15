-- Audit entries, guardian consents and submitted report versions are history.
-- The application never rewrites them, and the database refuses if it tries.
CREATE OR REPLACE FUNCTION mad_refuse_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END $$;
--> statement-breakpoint
CREATE TRIGGER audit_logs_append_only BEFORE UPDATE OR DELETE ON "audit_logs"
  FOR EACH ROW EXECUTE FUNCTION mad_refuse_change();
--> statement-breakpoint
CREATE TRIGGER guardian_consents_append_only BEFORE UPDATE OR DELETE ON "guardian_consents"
  FOR EACH ROW EXECUTE FUNCTION mad_refuse_change();
--> statement-breakpoint
CREATE TRIGGER financial_report_versions_append_only BEFORE UPDATE OR DELETE ON "financial_report_versions"
  FOR EACH ROW EXECUTE FUNCTION mad_refuse_change();
--> statement-breakpoint
-- An appeal must be decided by someone other than the person who decided the dispute.
CREATE OR REPLACE FUNCTION mad_check_appeal_reviewer() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.decided_by IS NOT NULL AND NEW.decided_by = (SELECT decided_by FROM review_disputes WHERE id = NEW.dispute_id) THEN
    RAISE EXCEPTION 'appeal must be decided by a different reviewer' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER review_appeals_second_reviewer BEFORE INSERT OR UPDATE ON "review_appeals"
  FOR EACH ROW EXECUTE FUNCTION mad_check_appeal_reviewer();
