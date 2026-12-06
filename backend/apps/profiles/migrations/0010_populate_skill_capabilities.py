from django.db import migrations


def populate_skill_capabilities(apps, schema_editor):
    SkillCategory = apps.get_model("profiles", "SkillCategory")

    digital_names = {
        "دیجیتال و نرم‌افزار",
        "طراحی و توسعه وب",
        "طراحی گرافیک و لوگو",
        "تدوین و تولید محتوا",
        "تایپ و ترجمه",
        "برنامه‌نویسی",
    }
    worker_loc_names = {
        "تعمیر لوازم خانگی",
        "نجاری و کابینت‌سازی",
    }

    SkillCategory.objects.filter(name__in=digital_names).update(
        supports_remote=True,
        supports_worker_location=True,
    )
    SkillCategory.objects.filter(name__in=worker_loc_names).update(
        supports_worker_location=True,
    )


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ("profiles", "0009_skillcategory_supports_remote_and_more"),
    ]

    operations = [
        migrations.RunPython(populate_skill_capabilities, noop_reverse),
    ]
