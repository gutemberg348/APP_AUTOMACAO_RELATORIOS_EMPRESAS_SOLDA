INSERT INTO "report_types" ("id", "code", "name", "description", "active", "config", "createdAt", "updatedAt")
VALUES (gen_random_uuid(), 'PERS', 'Personalizado',
  'Relatório com páginas selecionadas e ordenadas no preenchimento.',
  true, '{"submissionRequiredKeys":[],"editableFieldsByRoleCode":{}}'::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;
