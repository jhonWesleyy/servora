-- Roda só quando o volume do Postgres é criado. Cada serviço tem o próprio
-- banco no cluster compartilhado (ver docs/adr/0002).
CREATE DATABASE atendepro_messaging OWNER atendepro;
CREATE DATABASE atendepro_messaging_test OWNER atendepro;
