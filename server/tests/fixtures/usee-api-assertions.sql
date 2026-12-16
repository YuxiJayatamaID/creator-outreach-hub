-- Exercise the same gateway as PostgREST's NOLOGIN anon role, READ ONLY.
BEGIN READ ONLY;
SELECT set_config('request.headers','{"x-outreach-reader-key":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}',true);
SET LOCAL ROLE anon;
DO $$
DECLARE a text:='ms:11111111-1111-4111-8111-111111111111:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 b text:='ms:11111111-1111-4111-8111-111111111111:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'; v jsonb;
BEGIN
  PERFORM set_config('app.outreach_identity',b,true);
  v:=public.creator_outreach_read(a,'mailboxes','{}');
  ASSERT jsonb_array_length(v->'mailboxes')=1;
  ASSERT v->'mailboxes'->0->>'mailbox'='a@example.invalid';
  ASSERT current_setting('app.outreach_identity')=b;
  v:=public.creator_outreach_read(a,'messages','{"mailbox":"a@example.invalid"}');
  ASSERT jsonb_array_length(v->'messages')=2;
  ASSERT v->'messages'->0->>'messageId'='a-reply';
  v:=public.creator_outreach_read(a,'messages','{"mailbox":"a@example.invalid","search":"Sample B"}');
  ASSERT jsonb_array_length(v->'messages')=0;
  v:=public.creator_outreach_read(a,'messages','{"mailbox":"a@example.invalid","limit":1}');
  ASSERT jsonb_array_length(v->'messages')=1 AND (v->>'hasMore')::boolean;
  v:=public.creator_outreach_read(a,'conversation','{"mailbox":"a@example.invalid","conversation":"shared-conversation"}');
  ASSERT jsonb_array_length(v->'messages')=2;
  ASSERT v->'messages'->0->>'messageId'='shared-id';
  ASSERT v->'messages'->1->>'messageId'='a-reply';
  BEGIN
    PERFORM public.creator_outreach_read(a,'messages','{"mailbox":"b@example.invalid"}');
    RAISE EXCEPTION 'Foreign mailbox was not denied';
  EXCEPTION WHEN SQLSTATE 'PT404' THEN NULL; END;
  BEGIN
    PERFORM public.creator_outreach_read(a,'conversation','{"mailbox":"b@example.invalid","message_id":"shared-id"}');
    RAISE EXCEPTION 'Foreign conversation was not denied';
  EXCEPTION WHEN SQLSTATE 'PT404' THEN NULL; END;
  BEGIN
    PERFORM public.creator_outreach_read(a,'messages','{"mailbox":"pending@example.invalid"}');
    RAISE EXCEPTION 'Pending assignment was not denied';
  EXCEPTION WHEN SQLSTATE 'PT404' THEN NULL; END;
  BEGIN
    PERFORM public.creator_outreach_read(a,'messages','{"mailbox":"a@example.invalid","identity":"spoofed"}');
    RAISE EXCEPTION 'Identity override was not denied';
  EXCEPTION WHEN SQLSTATE 'PT400' THEN NULL; END;
  BEGIN
    PERFORM public.creator_outreach_read(a,'messages','{"mailbox":"a@example.invalid","limit":101}');
    RAISE EXCEPTION 'Unbounded query was not denied';
  EXCEPTION WHEN SQLSTATE 'PT400' THEN NULL; END;
  BEGIN
    PERFORM public.creator_outreach_read(a,'write','{}');
    RAISE EXCEPTION 'Write operation was not denied';
  EXCEPTION WHEN SQLSTATE 'PT400' THEN NULL; END;
  BEGIN
    PERFORM preview FROM usee_workspace.ew_messages;
    RAISE EXCEPTION 'Anonymous source access was not denied';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.headers','{}',true);
  BEGIN
    PERFORM public.creator_outreach_read(a,'mailboxes','{}');
    RAISE EXCEPTION 'Missing reader token was not denied';
  EXCEPTION WHEN SQLSTATE 'PT401' THEN NULL; END;
  PERFORM set_config('request.headers','{"x-outreach-reader-key":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}',true);
  BEGIN
    PERFORM public.creator_outreach_read(a,'mailboxes','{}');
    RAISE EXCEPTION 'Wrong reader token was not denied';
  EXCEPTION WHEN SQLSTATE 'PT401' THEN NULL; END;
END $$;
ROLLBACK;

DO $$ BEGIN
  ASSERT NOT (SELECT rolcanlogin FROM pg_roles WHERE rolname='creator_outreach_reader');
  ASSERT NOT has_schema_privilege('creator_outreach_reader','creator_outreach_private','CREATE');
  ASSERT NOT EXISTS(SELECT 1 FROM pg_auth_members WHERE roleid='creator_outreach_reader'::regrole
    AND member='synthetic_installer'::regrole AND grantor='synthetic_installer'::regrole);
  ASSERT (SELECT count(*) FROM pg_auth_members WHERE roleid='creator_outreach_reader'::regrole
    AND member='synthetic_installer'::regrole)=1;
  ASSERT EXISTS(SELECT 1 FROM pg_auth_members m JOIN public.synthetic_membership_snapshot s
    ON s.grantor=m.grantor AND s.admin_option=m.admin_option AND s.inherit_option=m.inherit_option
    AND s.set_option=m.set_option WHERE m.roleid='creator_outreach_reader'::regrole
    AND m.member='synthetic_installer'::regrole);
  ASSERT (SELECT state FROM net.synthetic_queue WHERE id=1)='queued-before-api';
  ASSERT (SELECT state FROM usee_workspace.ew_deliveries WHERE id='queued-before-test')='queued';
  ASSERT (SELECT provolatile='s' AND NOT prosecdef FROM pg_proc
    WHERE oid='public.creator_outreach_read(text,text,jsonb)'::regprocedure);
  ASSERT (SELECT prosecdef AND proowner='creator_outreach_reader'::regrole FROM pg_proc
    WHERE oid='creator_outreach_private.read_email(text,text,jsonb)'::regprocedure);
END $$;

-- Reassignment and deactivation only modify the isolated synthetic fixture.
UPDATE usee_workspace.ew_mailboxes SET owner='b' WHERE mailbox='a@example.invalid';
BEGIN READ ONLY;
SELECT set_config('request.headers','{"x-outreach-reader-key":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}',true);
SET LOCAL ROLE anon;
DO $$ BEGIN
  BEGIN
    PERFORM public.creator_outreach_read('ms:11111111-1111-4111-8111-111111111111:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'messages','{"mailbox":"a@example.invalid"}');
    RAISE EXCEPTION 'Stale assignment was not denied';
  EXCEPTION WHEN SQLSTATE 'PT404' THEN NULL; END;
END $$;
ROLLBACK;
UPDATE usee_workspace.members SET status='disabled' WHERE id='a';
BEGIN READ ONLY;
SELECT set_config('request.headers','{"x-outreach-reader-key":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}',true);
SET LOCAL ROLE anon;
DO $$ BEGIN
  BEGIN
    PERFORM public.creator_outreach_read('ms:11111111-1111-4111-8111-111111111111:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','mailboxes','{}');
    RAISE EXCEPTION 'Inactive member was not denied';
  EXCEPTION WHEN SQLSTATE 'PT403' THEN NULL; END;
END $$;
ROLLBACK;
