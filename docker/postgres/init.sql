-- Runs only when the Postgres volume is created. Each service owns its own
-- database in the shared cluster (see docs/adr/0002).
CREATE DATABASE atendepro_messaging OWNER atendepro;
CREATE DATABASE atendepro_messaging_test OWNER atendepro;
