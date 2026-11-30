from django.core.management.base import BaseCommand, CommandError

from apps.payments.services.ledger import reconcile_wallets


class Command(BaseCommand):
    help = "Reconcile every Wallet.balance against SUM(succeeded Transaction.amount)."

    def handle(self, *args, **options):
        mismatches = reconcile_wallets()
        if mismatches:
            for m in mismatches:
                self.stderr.write(
                    self.style.ERROR(
                        f"Mismatch wallet={m['wallet_id']} ({m['owner_type']}): "
                        f"cached={m['cached_balance']} ledger={m['ledger_sum']} diff={m['diff']}"
                    )
                )
            raise CommandError(f"Found {len(mismatches)} wallet reconciliation mismatch(es).")

        self.stdout.write(self.style.SUCCESS("All wallets reconciled cleanly (0 mismatches)."))
