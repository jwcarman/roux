-- Who holds which role: one role a person. Roles and what they grant are declared in the app's
-- app.json and held in memory, never here; role is a role id from that file ("superadmin").
create table roux_identity_role (
    identity_id uuid primary key references roux_identity (id) on delete cascade,
    role        text not null
);
create index roux_identity_role_role_idx on roux_identity_role (role);
