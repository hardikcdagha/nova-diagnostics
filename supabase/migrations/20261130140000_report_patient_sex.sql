-- Gender on uploaded reports.
--
-- A report can be filed under a relative's patient record (one record per
-- mobile, so a family sharing a number shares a record). Giving each report
-- its own gender lets "Mrs. Bharti Lodaya" be female even when her report is
-- filed under Chandresh Dagha's record. Additive: one nullable column.
--
-- Also fills it for the 92 reports whose name began with Mr, Mrs, Ms or
-- Master before the 30 Nov 2026 name cleanup (Mr/Master male, Mrs/Ms female).
-- Reports with no title are left blank for staff to fill in.

alter table public.reports
  add column if not exists patient_sex text
  check (patient_sex is null or patient_sex in ('female', 'male', 'other'));

update public.reports r
   set patient_sex = v.sex
  from (values
    ('2619edeb-6fc0-4673-959a-07974634d0d4','male'),
    ('4625cf4f-cd6c-4259-92fb-4e8d8ae4b003','male'),
    ('3607277f-9974-491d-9790-926cd8ed6454','male'),
    ('f4d0fe1b-4eea-4a40-ae9c-ac0e01c2c0ed','male'),
    ('75b56ee8-3e9d-40ce-8ac2-6dffa330cfe2','male'),
    ('e32ef87c-a284-4d7a-9513-450f8a3d284a','female'),
    ('85e9379f-fa5e-4e64-8322-15772bd90be0','male'),
    ('11e8e733-9878-4265-83c0-d8937fc3d677','male'),
    ('279eec6f-c2cd-4a76-8fb2-0a9b229822ea','male'),
    ('9cf90cec-aac8-4a11-85cc-93c258e812da','female'),
    ('6ff503e1-bdde-458b-8ef5-b046d6715455','female'),
    ('80b8d557-3cfd-4b3c-b689-c19b5a8884a4','male'),
    ('bf0591f8-c642-4e2a-9f0a-1ed4e86fd913','female'),
    ('7d1657b6-be53-4223-bb42-bf489d9949ba','male'),
    ('af92cfae-d1cf-4940-b4a8-9ee0b41b966c','male'),
    ('de34db42-809f-4ab9-ba5f-156b53448426','female'),
    ('fbe7c21b-f051-41db-b3f3-2214e2197433','female'),
    ('25f7cedd-fb47-4018-b34e-727e2c215950','male'),
    ('601eb53c-5d42-4c9b-99fd-9e834739bf5d','female'),
    ('2c8e42da-a73d-492a-a9c0-6ecb1615bf88','female'),
    ('787b866c-613c-4809-bf28-652411fb09e1','male'),
    ('637b5450-2346-4f9b-bc63-2c30bfdabacf','male'),
    ('c70b2628-1686-4704-8e3d-52412bed606b','male'),
    ('1ad9ae6d-980a-4019-89a6-86ea193016ea','female'),
    ('e17c82fc-76bd-433b-a879-e1cbda712c66','male'),
    ('56cc58c7-7e04-45b5-9802-71f5312073af','male'),
    ('ae5b46ba-48fc-4f88-9310-e65e5fef3187','male'),
    ('3150e33e-05b9-422f-aba6-2ef949bfab85','female'),
    ('c3190a5e-c263-490c-8465-1f6b7abfc901','female'),
    ('195cc9aa-c71e-4a9b-bf61-e44b6ee3a1a9','female'),
    ('ea97ad6b-5307-45cc-b71a-9610c295d923','male'),
    ('3e86400f-bb9f-49cf-aa29-54260eb317ec','female'),
    ('ff7d6105-0053-4b83-86ae-57a73f12f0db','female'),
    ('8ef71712-5776-4910-bcfe-7e461c9b67fe','male'),
    ('5e481e8a-36ee-4bac-b4a1-b22caa55a605','female'),
    ('1d6db1ae-413c-4fd5-8593-d0b294cca067','female'),
    ('b12fc5ff-e50f-4bbf-83f7-6f0bfbadb0ce','female'),
    ('c8f4c998-2a05-4b19-a4be-571451cdda0c','female'),
    ('2bc8ee6b-1c17-4518-a7ac-58a567f00110','female'),
    ('7758abb1-d49a-4aec-955b-be3815e76f7d','male'),
    ('eaa706ed-4342-4f77-9009-6d54ad051286','male'),
    ('9da4ce06-bc1a-4c2d-a4a7-9594857a6a98','female'),
    ('1aabe66d-92ae-4646-97c0-a638d7298663','male'),
    ('8298a207-cfbe-4c95-9788-d159247de79a','male'),
    ('f9726b41-efe9-44a3-988f-f45eaab91187','female'),
    ('ea3612ab-55ad-4f5a-a33e-ba470b848319','male'),
    ('06dcc803-e8de-4524-bb6c-011690f27739','female'),
    ('e276a15c-64f5-4ed6-b869-a28c9c851b11','male'),
    ('aac3ac8a-e15c-4938-842e-0e11d7762e11','male'),
    ('16364f47-e6b7-4f10-bc8e-694c8f4f79ce','female'),
    ('f29d950d-4109-4c1a-a649-1bf554537b23','female'),
    ('ab84a9c4-305a-4c5f-8b0c-3f998651c38d','male'),
    ('6e07e24a-f143-4f29-a3b7-fa9975eac9ef','male'),
    ('16209edb-93b7-4259-bb64-49036f18ab76','male'),
    ('25d603dd-e887-46e4-871e-d15e7bece6fd','female'),
    ('82631064-7d86-49f3-9f70-e8b2520184fc','female'),
    ('ea713d94-5e4a-4d34-87b4-ed3aeb2eda8d','female'),
    ('09221cd5-cd49-4996-9eaf-0803cb4d722e','male'),
    ('bb11d7dc-6cbe-484a-b94f-8e618d611aa2','male'),
    ('ff4b187c-fcfc-498a-9af3-caa8040bab37','male'),
    ('6bdfdf97-b511-4d46-94ef-cf14b6776a70','male'),
    ('70577d6c-86d9-45e4-81b5-1f6ec684b787','male'),
    ('ff49c6b0-4efd-41cb-bf82-e1e8f62f1170','female'),
    ('33018fa3-d72b-4516-901d-d2fe14f2a18b','female'),
    ('b658e15e-7a14-4312-9f47-9b971a94170e','female'),
    ('ab9fe351-e5d5-4f9f-a52e-a3c6850a6daa','female'),
    ('6fad43c8-7178-482d-b3ca-caebfe3d6523','female'),
    ('6605d68b-e308-45ab-879a-51816554e20d','male'),
    ('5251014d-71a3-46df-b7e9-11bf181ce5a3','male'),
    ('40ce58ed-6579-48ee-90ab-ef5a3e24ca60','female'),
    ('1de352b7-c61c-4f3d-89ee-036be7bd93a2','male'),
    ('67895c94-9748-4903-b1bd-d965b1d1d9c0','female'),
    ('d1eeb596-fd3f-4395-879d-f6e7e5be110d','male'),
    ('707d427b-e62a-4713-a670-ccb6b8314cae','male'),
    ('311bd786-a536-4760-ace0-33c248561b01','male'),
    ('b85bddd2-0d2f-432e-9819-f9e671e84784','male'),
    ('90fd1ba1-65dd-4d6a-9daf-110230bd9f4a','male'),
    ('355e06f6-8719-4b95-8aec-d3d431f56a01','male'),
    ('f0caaa29-5f1e-4b93-b746-818740fcdc52','female'),
    ('33dfd267-ec83-4520-9274-9a8fcab93ecd','female'),
    ('e4481fd5-3e27-4841-bc33-3a0a99b0054e','male'),
    ('4fff2b4b-3921-48b6-9b4f-1297e844f479','female'),
    ('a0bd83ac-0848-49dd-94ca-d1eee119c64c','male'),
    ('f7af4146-8746-493f-a2b8-229a45f29d1f','male'),
    ('ec83e30e-654b-4a8e-a21d-0bc713de2d04','male'),
    ('936dfa71-a6b2-47a1-83d8-6634189943f2','female'),
    ('cacc0f8b-db85-42fd-97fa-88e66d9a65f7','male'),
    ('e82c055b-3e20-4b44-aa0c-0012cdade5ae','female'),
    ('a6f7b192-c793-4f0a-a459-1bd26cd18e02','male'),
    ('c3441001-5b6f-42f0-91e7-1ba6596e6a5d','male'),
    ('4914f68e-0291-439b-9cd7-03d5f90d2a33','male'),
    ('a67a9941-c27c-43de-a7e7-80a58c220895','male')
  ) as v(id, sex)
 where r.id = v.id::uuid
   and r.patient_sex is null;
