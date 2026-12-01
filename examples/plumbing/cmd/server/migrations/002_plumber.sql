-- PLUMBER: the people who do the work, on their phones. They see the team and, later, their own
-- jobs; never customers, prices or invoices.
insert into roux_role (id, name) values (gen_random_uuid(), 'PLUMBER') on conflict (name) do nothing;
insert into roux_role_permission (role_id, permission)
select r.id, 'users.read' from roux_role r where r.name = 'PLUMBER'
on conflict do nothing;
