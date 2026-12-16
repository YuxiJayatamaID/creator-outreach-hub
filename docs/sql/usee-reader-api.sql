-- Add a bounded read API. Render the hash placeholder before installation.
-- The reader stays NOLOGIN; no pg_net/PUBLIC defaults or source rows change.
BEGIN;
SET LOCAL lock_timeout='1s';
SET LOCAL statement_timeout='5s';

DO $$
DECLARE r record; old_memberships jsonb; own_membership jsonb;
BEGIN
  IF '__OUTREACH_READER_KEY_SHA256__' !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'Render the server reader token hash before installation';
  END IF;
  SELECT * INTO STRICT r FROM pg_roles WHERE rolname='creator_outreach_reader';
  IF r.rolcanlogin OR r.rolsuper OR r.rolbypassrls OR
     EXISTS(SELECT 1 FROM pg_auth_members WHERE member=r.oid) THEN
    RAISE EXCEPTION 'Reader must remain a standalone NOLOGIN role without elevated access';
  END IF;
  IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='usee_workspace' AND c.relname IN('members','ew_mailboxes','ew_messages')
        AND c.relkind='r' AND c.relrowsecurity AND c.relowner<>r.oid)=3 THEN NULL;
  ELSE RAISE EXCEPTION 'Reader requires existing source RLS and cannot own the source'; END IF;
  IF EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='usee_workspace' AND c.relkind IN('r','p') AND
      (has_any_column_privilege(r.oid,c.oid,'INSERT,UPDATE') OR
       has_table_privilege(r.oid,c.oid,'DELETE,TRUNCATE,TRIGGER'))) THEN
    RAISE EXCEPTION 'Unexpected source write privileges';
  END IF;
  IF EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='creator_outreach_private' AND
    (nspowner<>(SELECT oid FROM pg_roles WHERE rolname=current_user) OR
     obj_description(oid,'pg_namespace') IS DISTINCT FROM 'creator-outreach-read-api-v1')) THEN
    RAISE EXCEPTION 'Do not replace an unrelated private schema';
  END IF;
  IF to_regprocedure('public.creator_outreach_read(text,text,jsonb)') IS NOT NULL AND
     (SELECT obj_description(oid,'pg_proc') FROM pg_proc WHERE oid=
       to_regprocedure('public.creator_outreach_read(text,text,jsonb)')) IS DISTINCT FROM
       'creator-outreach-read-api-v1' THEN
    RAISE EXCEPTION 'Do not replace an unrelated public function';
  END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(m) ORDER BY m.grantor),'[]'::jsonb)
    INTO old_memberships FROM pg_auth_members m
    WHERE m.roleid=r.oid AND m.member=(SELECT oid FROM pg_roles WHERE rolname=current_user);
  PERFORM set_config('creator_outreach.install_memberships',old_memberships::text,true);
  PERFORM set_config('creator_outreach.install_role',current_user,true);
  PERFORM set_config('creator_outreach.install_changed_set',
    (NOT pg_has_role(current_user,r.oid,'SET'))::text,true);
  IF NOT pg_has_role(current_user,r.oid,'SET') THEN
    -- The installer is already the reader's delegated ADMIN. This temporary
    -- membership only permits assigning the new helper to that narrow role.
    EXECUTE format('GRANT creator_outreach_reader TO %I WITH SET TRUE',current_user);
    EXECUTE format('GRANT creator_outreach_reader TO %I WITH INHERIT FALSE',current_user);
  END IF;
END $$;

CREATE SCHEMA IF NOT EXISTS creator_outreach_private;
COMMENT ON SCHEMA creator_outreach_private IS 'creator-outreach-read-api-v1';
REVOKE ALL ON SCHEMA creator_outreach_private FROM PUBLIC;
GRANT USAGE,CREATE ON SCHEMA creator_outreach_private TO creator_outreach_reader;
GRANT USAGE ON SCHEMA creator_outreach_private TO anon;

SET LOCAL ROLE creator_outreach_reader;
CREATE OR REPLACE FUNCTION creator_outreach_private.read_email(
  p_identity text,p_operation text,p_payload jsonb DEFAULT '{}'::jsonb
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=pg_catalog SET row_security=on
SET lock_timeout='1s' SET statement_timeout='3s'
AS $$
DECLARE key_text text; box text; search_text text; page_limit integer; page_offset integer;
  conversation_id text; message_key text; rows_json jsonb; result_rows jsonb;
  allowed_keys text[]; more_rows boolean;
  previous_identity text:=current_setting('app.outreach_identity',true);
BEGIN
  key_text:=coalesce(nullif(current_setting('request.headers',true),'')::jsonb->>'x-outreach-reader-key','');
  IF key_text !~ '^[A-Za-z0-9_-]{64}$' OR
     encode(sha256(convert_to(key_text,'UTF8')),'hex')<>'__OUTREACH_READER_KEY_SHA256__' THEN
    RAISE SQLSTATE 'PT401' USING MESSAGE='reader_key_required';
  END IF;
  IF current_user<>'creator_outreach_reader' THEN
    RAISE SQLSTATE 'PT503' USING MESSAGE='reader_owner_invalid';
  END IF;
  IF p_identity IS NULL OR p_identity !~ '^ms:[0-9a-fA-F-]{36}:[0-9a-fA-F-]{36}$'
     OR p_payload IS NULL OR jsonb_typeof(p_payload)<>'object' THEN
    RAISE SQLSTATE 'PT400' USING MESSAGE='invalid_company_query';
  END IF;
  allowed_keys:=CASE p_operation
    WHEN 'mailboxes' THEN ARRAY[]::text[]
    WHEN 'messages' THEN ARRAY['mailbox','search','limit','offset']
    WHEN 'conversation' THEN ARRAY['mailbox','conversation','message_id']
    ELSE NULL END;
  IF allowed_keys IS NULL OR EXISTS(SELECT 1 FROM jsonb_object_keys(p_payload) k
    WHERE k<>ALL(allowed_keys)) THEN
    RAISE SQLSTATE 'PT400' USING MESSAGE='invalid_company_query';
  END IF;
  PERFORM set_config('app.outreach_identity',p_identity,true);
  IF NOT EXISTS(SELECT 1 FROM usee_workspace.members WHERE identity=p_identity AND status='active') THEN
    RAISE SQLSTATE 'PT403' USING MESSAGE='company_membership_required';
  END IF;
  IF p_operation='mailboxes' THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object('mailbox',b.mailbox,'pic',b.pic,'mode',b.mode)
      ORDER BY b.mailbox),'[]'::jsonb) INTO result_rows
    FROM usee_workspace.ew_mailboxes b JOIN usee_workspace.members u ON u.id=b.owner
    WHERE u.identity=p_identity AND u.status='active' AND b.status='verified';
    PERFORM set_config('app.outreach_identity',coalesce(previous_identity,''),true);
    RETURN jsonb_build_object('dataConnected',true,'readOnly',true,'mailboxes',result_rows);
  END IF;
  box:=p_payload->>'mailbox';
  IF box IS NULL OR btrim(box)='' OR octet_length(box)>320 OR box~'[[:cntrl:]]' THEN
    RAISE SQLSTATE 'PT400' USING MESSAGE='invalid_company_query';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM usee_workspace.ew_mailboxes b JOIN usee_workspace.members u ON u.id=b.owner
    WHERE u.identity=p_identity AND u.status='active' AND b.status='verified' AND b.mailbox=box) THEN
    RAISE SQLSTATE 'PT404' USING MESSAGE='company_resource_not_found';
  END IF;
  IF p_operation='messages' THEN
    search_text:=coalesce(p_payload->>'search','');
    page_limit:=coalesce((p_payload->>'limit')::integer,50);
    page_offset:=coalesce((p_payload->>'offset')::integer,0);
    IF page_limit NOT BETWEEN 1 AND 100 OR page_offset NOT BETWEEN 0 AND 5000 OR
       octet_length(search_text)>160 OR search_text~'[[:cntrl:]]' THEN
      RAISE SQLSTATE 'PT400' USING MESSAGE='invalid_company_query';
    END IF;
  ELSE
    page_limit:=100; page_offset:=0;
    conversation_id:=p_payload->>'conversation'; message_key:=p_payload->>'message_id';
    IF (conversation_id IS NULL)=(message_key IS NULL) OR
       btrim(coalesce(conversation_id,message_key))='' OR
       octet_length(coalesce(conversation_id,message_key))>8192 OR
       coalesce(conversation_id,message_key)~'[[:cntrl:]]' THEN
      RAISE SQLSTATE 'PT400' USING MESSAGE='invalid_company_query';
    END IF;
  END IF;
  SELECT coalesce(jsonb_agg(x.item ORDER BY x.at DESC,x.message_id DESC),'[]'::jsonb)
  INTO rows_json FROM (
    SELECT m.at,m.message_id,jsonb_build_object(
      'mailbox',m.mailbox,'messageId',m.message_id,'conversation',m.conversation,
      'direction',m.direction,'at',m.at,'sender',left(m.sender,320),
      'recipients',left(m.recipients,4000),'subject',left(coalesce(m.subject,''),2000),
      'preview',left(coalesce(m.preview,''),10000),'outlookLink',coalesce(m.web_link,'')) AS item
    FROM usee_workspace.ew_messages m
    JOIN usee_workspace.ew_mailboxes b ON b.mailbox=m.mailbox
    JOIN usee_workspace.members u ON u.id=b.owner
    WHERE u.identity=p_identity AND u.status='active' AND b.status='verified' AND b.mailbox=box
      AND ((p_operation='messages' AND
        (search_text='' OR strpos(lower(coalesce(m.subject,'')),lower(search_text))>0 OR
         strpos(lower(m.sender),lower(search_text))>0 OR strpos(lower(coalesce(m.preview,'')),lower(search_text))>0))
        OR (p_operation='conversation' AND
          ((conversation_id IS NOT NULL AND m.conversation=conversation_id) OR
           (message_key IS NOT NULL AND m.message_id=message_key))))
    ORDER BY m.at DESC,m.message_id DESC LIMIT page_limit+1 OFFSET page_offset
  ) x;
  IF p_operation='conversation' AND jsonb_array_length(rows_json)=0 THEN
    RAISE SQLSTATE 'PT404' USING MESSAGE='company_resource_not_found';
  END IF;
  more_rows:=jsonb_array_length(rows_json)>page_limit;
  SELECT coalesce(jsonb_agg(value ORDER BY
    CASE WHEN p_operation='conversation' THEN -ordinality ELSE ordinality END),'[]'::jsonb)
  INTO result_rows FROM jsonb_array_elements(rows_json) WITH ORDINALITY t(value,ordinality)
  WHERE ordinality<=page_limit;
  PERFORM set_config('app.outreach_identity',coalesce(previous_identity,''),true);
  RETURN jsonb_build_object('dataConnected',true,'readOnly',true,'messages',result_rows,'hasMore',more_rows);
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
  PERFORM set_config('app.outreach_identity',coalesce(previous_identity,''),true);
  RAISE SQLSTATE 'PT400' USING MESSAGE='invalid_company_query';
WHEN OTHERS THEN
  PERFORM set_config('app.outreach_identity',coalesce(previous_identity,''),true);
  RAISE;
END $$;
COMMENT ON FUNCTION creator_outreach_private.read_email(text,text,jsonb) IS 'creator-outreach-read-api-v1';
REVOKE ALL ON FUNCTION creator_outreach_private.read_email(text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION creator_outreach_private.read_email(text,text,jsonb) TO anon;
DO $$ BEGIN
  EXECUTE format('SET LOCAL ROLE %I',current_setting('creator_outreach.install_role'));
END $$;
REVOKE CREATE ON SCHEMA creator_outreach_private FROM creator_outreach_reader;

CREATE OR REPLACE FUNCTION public.creator_outreach_read(
  p_identity text,p_operation text,p_payload jsonb DEFAULT '{}'::jsonb
) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog
SET lock_timeout='1s' SET statement_timeout='3s'
AS $$ SELECT creator_outreach_private.read_email(p_identity,p_operation,p_payload) $$;
COMMENT ON FUNCTION public.creator_outreach_read(text,text,jsonb) IS 'creator-outreach-read-api-v1';
REVOKE ALL ON FUNCTION public.creator_outreach_read(text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.creator_outreach_read(text,text,jsonb) TO anon;

DO $$
DECLARE own_before jsonb; after_memberships jsonb; before_memberships jsonb; installer_oid oid;
BEGIN
  IF current_user<>current_setting('creator_outreach.install_role') THEN
    RAISE EXCEPTION 'Installer session identity changed';
  END IF;
  SELECT oid INTO installer_oid FROM pg_roles WHERE rolname=current_user;
  before_memberships:=current_setting('creator_outreach.install_memberships')::jsonb;
  IF current_setting('creator_outreach.install_changed_set')::boolean THEN
    SELECT value INTO own_before FROM jsonb_array_elements(before_memberships)
      WHERE (value->>'grantor')::oid=installer_oid;
    IF own_before IS NULL THEN
      EXECUTE format('REVOKE creator_outreach_reader FROM %I GRANTED BY %I',current_user,current_user);
    ELSE
      EXECUTE format('GRANT creator_outreach_reader TO %I WITH SET %s',current_user,own_before->>'set_option');
      EXECUTE format('GRANT creator_outreach_reader TO %I WITH INHERIT %s',current_user,own_before->>'inherit_option');
      EXECUTE format('GRANT creator_outreach_reader TO %I WITH ADMIN %s',current_user,own_before->>'admin_option');
    END IF;
  END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(m) ORDER BY m.grantor),'[]'::jsonb) INTO after_memberships
    FROM pg_auth_members m WHERE roleid=(SELECT oid FROM pg_roles WHERE rolname='creator_outreach_reader')
      AND member=installer_oid;
  IF after_memberships<>before_memberships THEN RAISE EXCEPTION 'Installer memberships were not restored'; END IF;
END $$;
NOTIFY pgrst,'reload schema';
COMMIT;

SELECT 'reader_api_installed' AS result,
  (SELECT NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls FROM pg_roles
    WHERE rolname='creator_outreach_reader') AS reader_remains_nologin,
  (SELECT provolatile='s' AND NOT prosecdef FROM pg_proc
    WHERE oid='public.creator_outreach_read(text,text,jsonb)'::regprocedure) AS api_read_only;
