insert into public.lab_tests(code,name,price_inr) values('CBC','Fixture test',410),('CRP','Second test',220);
insert into public.lab_parameters(code,name,unit) values('DEMO','Fixture parameter','units');
insert into public.lab_test_components(test_id,parameter_id) select t.id,p.id from lab_tests t cross join lab_parameters p;
