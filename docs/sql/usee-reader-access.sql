-- REVIEW PROPOSAL ONLY. The agent does not apply this to production.
-- Source grants for the NOLOGIN Data API helper. Do not enable a company
-- Supabase database login; see USEE_READER_API.md for the scoped HTTP gateway.
-- An authorized database maintainer must review/install it through the
-- company's normal access process, after verifying the three source tables.
-- No source rows, existing roles, existing policies or automation are changed.
-- A separate login credential is installed securely by IT; none is in this file.
BEGIN;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='creator_outreach_reader') THEN
    CREATE ROLE creator_outreach_reader NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT;
  END IF;
END $$;

GRANT CONNECT ON DATABASE postgres TO creator_outreach_reader;
GRANT USAGE ON SCHEMA usee_workspace TO creator_outreach_reader;
GRANT SELECT(id,identity,status) ON usee_workspace.members TO creator_outreach_reader;
GRANT SELECT(mailbox,pic,owner,status,mode) ON usee_workspace.ew_mailboxes TO creator_outreach_reader;
GRANT SELECT(mailbox,message_id,conversation,direction,at,sender,recipients,subject,preview,web_link)
  ON usee_workspace.ew_messages TO creator_outreach_reader;

-- Existing source tables must already have RLS enabled. Do not alter source
-- table RLS settings or owner rights as a side effect of this installation.
DO $$ BEGIN
  IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='usee_workspace' AND c.relname IN ('members','ew_mailboxes','ew_messages')
        AND c.relkind='r' AND c.relrowsecurity)=3 THEN
    NULL;
  ELSE RAISE EXCEPTION 'Required source RLS configuration is missing'; END IF;
END $$;

CREATE POLICY outreach_reader_members ON usee_workspace.members FOR SELECT
  TO creator_outreach_reader
  USING (identity=current_setting('app.outreach_identity',true) AND status='active');

CREATE POLICY outreach_reader_mailboxes ON usee_workspace.ew_mailboxes FOR SELECT
  TO creator_outreach_reader
  USING (status='verified' AND owner IN (
    SELECT id FROM usee_workspace.members
    WHERE identity=current_setting('app.outreach_identity',true) AND status='active'
  ));

CREATE POLICY outreach_reader_messages ON usee_workspace.ew_messages FOR SELECT
  TO creator_outreach_reader
  USING (mailbox IN (SELECT mailbox FROM usee_workspace.ew_mailboxes));

ALTER ROLE creator_outreach_reader SET default_transaction_read_only=on;
ALTER ROLE creator_outreach_reader SET statement_timeout='3s';
COMMIT;
