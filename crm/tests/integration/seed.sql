insert into auth.users(id,email,email_confirmed_at) values('00000000-0000-4000-8000-000000000001','staff@example.invalid',now()),('00000000-0000-4000-8000-000000000002','patient@example.invalid',now());
insert into staff_users(user_id,role,active,full_name,email) select id,'admin',true,'Fixture staff',email from auth.users where email='staff@example.invalid';
insert into contact_enquiries(full_name,mobile,email,message,status) values ('Sample enquiry','9999999999','patient@example.invalid','A question','Viewed');
insert into prescription_requests(full_name,mobile,email,status) values('Sample prescription','9999999999','patient@example.invalid','Viewed');
insert into home_collection_requests(full_name,mobile,email,status,preferred_date,preferred_time_slot,area_location,test_package_required) values ('Sample booking','9999999999','patient@example.invalid','Viewed',current_date+1,'09:00','Vashi','CBC');
