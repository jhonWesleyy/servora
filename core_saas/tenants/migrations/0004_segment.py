from django.db import migrations, models

# Ramos de serviço técnico (ADR 0008). Os segmentos do público anterior não têm equivalente.
NEW_SEGMENTS = {"hvac", "appliance_repair", "pest_control", "maintenance", "electrical", "plumbing", "other"}


def old_niches_to_other(apps, schema_editor):
    Tenant = apps.get_model("tenants", "Tenant")
    Tenant.objects.exclude(segment__in=NEW_SEGMENTS).update(segment="other")


class Migration(migrations.Migration):
    dependencies = [("tenants", "0003_tenantsequence")]

    operations = [
        migrations.RenameField("tenant", "niche", "segment"),
        migrations.RunPython(old_niches_to_other, migrations.RunPython.noop),
        migrations.AlterField(
            model_name="tenant",
            name="segment",
            field=models.CharField(
                choices=[
                    ("hvac", "Climatização e refrigeração"),
                    ("appliance_repair", "Assistência técnica"),
                    ("pest_control", "Controle de pragas"),
                    ("maintenance", "Manutenção predial e residencial"),
                    ("electrical", "Elétrica"),
                    ("plumbing", "Hidráulica"),
                    ("other", "Outros serviços técnicos"),
                ],
                default="other",
                max_length=20,
            ),
        ),
    ]
