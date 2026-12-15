-- Synthetic CI database only. Never run against company data.
CREATE SCHEMA usee_workspace;
CREATE TABLE usee_workspace.members(id text primary key,identity text unique,status text);
CREATE TABLE usee_workspace.ew_mailboxes(mailbox text primary key,pic text,owner text,status text,mode text);
CREATE TABLE usee_workspace.ew_messages(mailbox text,message_id text,conversation text,direction text,at text,sender text,recipients text,subject text,preview text,web_link text,primary key(mailbox,message_id));
CREATE TABLE usee_workspace.ew_deliveries(id text primary key,state text);
ALTER TABLE usee_workspace.members ENABLE ROW LEVEL SECURITY;
ALTER TABLE usee_workspace.ew_mailboxes ENABLE ROW LEVEL SECURITY;
ALTER TABLE usee_workspace.ew_messages ENABLE ROW LEVEL SECURITY;
INSERT INTO usee_workspace.members VALUES
 ('a','ms:11111111-1111-4111-8111-111111111111:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','active'),
 ('b','ms:11111111-1111-4111-8111-111111111111:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','active');
INSERT INTO usee_workspace.ew_mailboxes VALUES
 ('a@example.invalid','PIC A','a','verified','manual'),
 ('b@example.invalid','PIC B','b','verified','manual'),
 ('pending@example.invalid','PIC A','a','pending','manual');
INSERT INTO usee_workspace.ew_messages VALUES
 ('a@example.invalid','shared-id','shared-conversation','received','2026-12-01T10:00:00Z','creator-a@example.invalid','[]','Sample A','Synthetic preview A','https://outlook.office.com/mail/deeplink/test-a'),
 ('a@example.invalid','a-reply','shared-conversation','sent','2026-12-02T10:00:00Z','a@example.invalid','[]','Sample A reply','Synthetic reply A','javascript:alert(1)'),
 ('b@example.invalid','shared-id','shared-conversation','received','2026-12-03T10:00:00Z','creator-b@example.invalid','[]','Sample B','Synthetic preview B','https://outlook.office.com/mail/deeplink/test-b');
INSERT INTO usee_workspace.ew_deliveries VALUES ('queued-before-test','queued');
