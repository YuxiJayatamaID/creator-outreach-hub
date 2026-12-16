-- Isolated synthetic CI only. None of these credentials are company secrets.
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN;
CREATE ROLE synthetic_installer LOGIN CREATEROLE PASSWORD 'synthetic-installer-only';
GRANT CREATE ON DATABASE postgres TO synthetic_installer;
GRANT USAGE,CREATE ON SCHEMA public TO synthetic_installer;
GRANT creator_outreach_reader TO synthetic_installer WITH ADMIN TRUE;
GRANT creator_outreach_reader TO synthetic_installer WITH SET FALSE;
GRANT creator_outreach_reader TO synthetic_installer WITH INHERIT FALSE;
CREATE SCHEMA net;
CREATE TABLE net.synthetic_queue(id integer primary key,state text);
INSERT INTO net.synthetic_queue VALUES(1,'queued-before-api');
GRANT USAGE ON SCHEMA net TO PUBLIC;
GRANT ALL ON net.synthetic_queue TO PUBLIC;

CREATE TABLE public.synthetic_membership_snapshot AS
 SELECT grantor,admin_option,inherit_option,set_option FROM pg_auth_members
 WHERE roleid='creator_outreach_reader'::regrole AND member='synthetic_installer'::regrole;
