-- Roda só quando o volume do Postgres é criado. Cada serviço tem o próprio
-- banco no cluster compartilhado (ver docs/adr/0002).
CREATE DATABASE servora_messaging OWNER servora;
CREATE DATABASE servora_messaging_test OWNER servora;
