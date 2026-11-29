from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand
from django.db import transaction

from apps.profiles.models import Profile, SkillCategory, WorkerProfile

User = get_user_model()

DEMO_WORKERS = [
    ("worker_sara", "09120010001", "سارا حسینی", "تهران", "توسعه‌دهنده فول‌استک Django و React با ۵ سال سابقه"),
    ("worker_reza", "09120010002", "رضا کریمی", "اصفهان", "متخصص بک‌اند پایتون، REST API و PostgreSQL"),
    ("worker_mina", "09120010003", "مینا نادری", "شیراز", "توسعه‌دهنده فرانت‌اند TypeScript و React"),
    ("worker_amir", "09120010004", "امیرحسین مرادی", "مشهد", "توسعه‌دهنده موبایل و وب، پیاده‌سازی سرویس‌های مقیاس‌پذیر"),
    ("worker_niloofar", "09120010005", "نیلوفر شریفی", "تهران", "برنامه‌نویس پایتون و اتوماسیون اسکریپت‌ها"),
    ("worker_mahdi", "09120010006", "مهدی قاسمی", "تبریز", "طراح و توسعه‌دهنده اپلیکیشن‌های تحت وب"),
    ("worker_zahra", "09120010007", "زهرا اکبری", "کرج", "متخصص React، Next.js و بهینه‌سازی رابط کاربری"),
    ("worker_pouya", "09120010008", "پویا رضایی", "تهران", "توسعه‌دهنده بک‌اند و یکپارچه‌سازی درگاه‌ها"),
    ("worker_hamed", "09120010009", "حامد فرهادی", "رشت", "برنامه‌نویس Node.js و Django"),
    ("worker_maryam", "09120010010", "مریم یوسفی", "یزد", "توسعه‌دهنده نرم‌افزارهای سازمانی و داشبورد"),
]


class Command(BaseCommand):
    help = "Seed 10 verified sample workers with completed profiles for programming jobs."

    def handle(self, *args, **options):
        programming = SkillCategory.objects.filter(name="برنامه‌نویسی").first()
        if programming is None:
            self.stderr.write(
                self.style.ERROR("SkillCategory 'برنامه‌نویسی' not found. Run loaddata skill_categories first.")
            )
            return

        created_count = 0
        with transaction.atomic():
            for username, phone, full_name, city, bio in DEMO_WORKERS:
                user, created = User.objects.get_or_create(
                    username=username,
                    defaults={
                        "phone": phone,
                        "is_active": True,
                        "is_phone_verified": True,
                        "role": User.Role.WORKER,
                    },
                )
                if created:
                    user.set_password("DemoPass123!")
                    user.save()
                    created_count += 1
                else:
                    changed = False
                    if not user.is_active:
                        user.is_active = True
                        changed = True
                    if not user.is_phone_verified:
                        user.is_phone_verified = True
                        changed = True
                    if user.role != User.Role.WORKER:
                        user.role = User.Role.WORKER
                        changed = True
                    if changed:
                        user.save()

                profile, _ = Profile.objects.get_or_create(user=user)
                profile.full_name = full_name
                profile.city = city
                profile.bio = bio
                profile.is_completed = True
                profile.save()

                worker_profile, _ = WorkerProfile.objects.get_or_create(user=user)
                worker_profile.work_modes = ["remote", "onsite"]
                worker_profile.save()
                worker_profile.skills.add(programming)

        self.stdout.write(
            self.style.SUCCESS(
                f"Demo workers ready (total={len(DEMO_WORKERS)}, newly_created={created_count}, password=DemoPass123!)."
            )
        )
