-- The list's view answers the contract's ItemRow as it is: day and at in their wire form, status
-- Open or Done. day_date and at_time stay as they are, for the filters, the sorts and the counts.
drop view item_list;
create view item_list as
select i.id,
       i.title,
       to_char(i.day, 'YYYY-MM-DD')                     as day,
       to_char(i.at_time, 'HH24:MI')                    as at,
       coalesce(a.names, '{}')                          as assignee_names,
       case when i.done then 'Done' else 'Open' end     as status,
       i.version,
       i.notes,
       i.done,
       i.created_by,
       i.day                                            as day_date,
       i.at_time,
       coalesce(a.ids, '{}')                            as assignee_ids,
       a.names[1]                                       as first_assignee_name
  from item i
  left join lateral (
        select array_agg(u.id order by lower(u.display_name), u.id)           as ids,
               array_agg(u.display_name order by lower(u.display_name), u.id) as names
          from item_assignee ia
          join roux_user u on u.id = ia.user_id
         where ia.item_id = i.id) a on true;
