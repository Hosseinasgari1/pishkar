from django.core.management.base import BaseCommand

from apps.payments.services.escrow import process_payment_timeouts


class Command(BaseCommand):
    help = "Auto-release overdue 72h completed workrooms and expire/freeze overdue deposits."

    def handle(self, *args, **options):
        stats = process_payment_timeouts()
        self.stdout.write(
            self.style.SUCCESS(
                f"Processed payment timeouts: auto_released={stats['auto_released']}, "
                f"deposit_expired={stats['deposit_expired']}, deposit_disputed={stats['deposit_disputed']}"
            )
        )
