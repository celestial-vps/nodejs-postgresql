ALTER TABLE hr_employee_documents
  ADD COLUMN original_file_name varchar(255),
  ADD COLUMN content_type varchar(100),
  ADD COLUMN file_size integer CHECK (file_size IS NULL OR file_size BETWEEN 1 AND 10485760);
