from django.core.management.base import BaseCommand

from apps.jobs.services.matching import expire_stale_invites


class Command(BaseCommand):
    help = "Expire overdue pending job invites and trigger replacement matching."

    def handle(self, *args, **options):
        expired = expire_stale_invites()
        self.stdout.write(self.style.SUCCESS(f"Expired {expired} pending invite(s)."))
