# پیشکار — فاز ۱، ۲ و ۳: احراز هویت، پروفایل، Matching، اتاق کار و پیام‌رسان

پیاده‌سازی فاز ۱ (ثبت‌نام، OTP، JWT و ویترین پروفایل)، فاز ۲ (ثبت درخواست کار با مدیا، موتور matching با حداکثر ۳ دعوت همزمان و انتخاب نهایی کارفرما) و فاز ۳ (کارگاه، اتاق کار یک‌به‌یک، پیام‌رسان بلادرنگ WebSocket با Channels/Redis + fallback REST و تب‌های رزرو فاز ۴).

---

## ساختار پروژه

```text
pishkar/
├── backend/
│   ├── config/
│   │   ├── settings/        # base.py / dev.py / prod.py
│   │   └── urls.py
│   ├── apps/
│   │   ├── accounts/        # User سفارشی، PhoneOTP، endpointهای احراز هویت
│   │   ├── profiles/        # Profile، WorkerProfile، EmployerProfile، SkillCategory + fixture
│   │   ├── jobs/            # JobRequest، JobMedia، JobInvite، matching و APIها
│   │   ├── chat/            # Workshop، WorkRoom، RoomMember، Message، REST + WebSocket
│   │   └── common/          # SmsBackend abstraction، نرمال‌سازی شماره موبایل، Throttle
│   ├── Dockerfile
│   ├── entrypoint.sh
│   ├── manage.py
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── api/             # Axios client + interceptor، tokenStore حافظه، سرویس‌های API
│   │   ├── auth/            # AuthContext و ProtectedRoute
│   │   ├── components/      # AuthLayout، DevCodeBox، ابزار اعتبارسنجی
│   │   └── pages/           # Register، Verify، Login، Onboarding، Dashboard
│   ├── Dockerfile
│   └── vite.config.ts
├── docker-compose.yml
└── .env.example
```

---

## اجرای سریع با Docker Compose (پیشنهادی برای PostgreSQL)

۱. فایل محیطی نمونه را کپی کنید:

```bash
cp .env.example .env
```

۲. سرویس‌ها (`postgres`، `backend`، `frontend`) را بالا بیاورید:

```bash
docker compose up --build
```

- فرانت‌اند: `http://localhost:5173`
- بک‌اند: `http://localhost:8000`

اسکریپت `backend/entrypoint.sh` هنگام اجرا به‌طور خودکار `migrate` و `loaddata skill_categories` را روی PostgreSQL اجرا می‌کند.

---

## استقرار روی سرور با Docker Compose (Production)

برای دیپلوی روی سرور (با Nginx، Gunicorn، PostgreSQL و اجرای دوره‌ای انقضای دعوت‌ها):

۱. روی سرور مخزن را کلون کنید و وارد پوشه شوید:

```bash
git clone <YOUR_GIT_REPO_URL> pishkar
cd pishkar
```

۲. فایل تنظیمات محیط تولید را بسازید و مقادیر `SECRET_KEY`، `POSTGRES_PASSWORD`، `ALLOWED_HOSTS`، `CORS_ALLOWED_ORIGINS` و `CSRF_TRUSTED_ORIGINS` را با دامنه یا IP سرور جایگزین کنید:

```bash
cp .env.prod.example .env
nano .env
```

> اگر فعلاً بدون SSL و با `http://SERVER_IP` تست می‌کنید، مقدار `JWT_REFRESH_COOKIE_SECURE=False` بگذارید و دامنه/IP را با `http://` در `CORS_ALLOWED_ORIGINS` و `CSRF_TRUSTED_ORIGINS` وارد کنید. پس از فعال‌سازی HTTPS آن را به `True` برگردانید.

۳. سرویس‌های تولید (`postgres`، `backend`، `scheduler`، `nginx`) را بسازید و اجرا کنید:

```bash
docker compose -f docker-compose.prod.yml up -d --build
```

۴. ساخت کاربر ادمین (اختیاری) و بررسی لاگ‌ها:

```bash
docker compose -f docker-compose.prod.yml exec backend python manage.py createsuperuser
docker compose -f docker-compose.prod.yml ps
```

۵. به‌روزرسانی‌های بعدی پس از `git push`:

```bash
git pull origin main
docker compose -f docker-compose.prod.yml up -d --build
```

---

## استقرار مستقیم روی سرور بدون Docker (Ubuntu / Linux + Nginx + Systemd)

اگر روی سرور Docker نصب نیست، کافی است **همین یک دستور** را با `sudo` روی سرور اجرا کنید تا پیش‌نیازها (Python، Node.js 22، Nginx)، فایل `.env`، دیتابیس، بیلد فرانت‌اند و سرویس‌های `systemd` به‌صورت خودکار نصب و اجرا شوند:

```bash
curl -fsSL https://raw.githubusercontent.com/Hosseinasgari1/pishkar/main/deploy/setup_server.sh | sudo bash
```

> اگر دامنه یا پورت خاص (غیر از `80`) دارید:
> `curl -fsSL https://raw.githubusercontent.com/Hosseinasgari1/pishkar/main/deploy/setup_server.sh | sudo bash -s -- yourdomain.com 80`

یا اگر دوست دارید مراحل را به‌صورت دستی کنترل کنید:

### ۱. نصب پیش‌نیازها روی سرور (Ubuntu/Debian)

```bash
sudo apt update
sudo apt install -y git python3 python3-venv python3-dev build-essential libpq-dev nginx curl
# نصب Node.js 22 (در صورت نداشتن Node 20+)
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
```

### ۲. کلون مخزن در مسیر استاندارد `/opt/pishkar`

> نکته: مخزن را داخل `/root` قرار ندهید چون سرویس Nginx (`www-data`) دسترسی خواندن فایل‌های داخل `/root` را نخواهد داشت.

```bash
sudo mkdir -p /opt/pishkar
sudo chown -R $USER:$USER /opt/pishkar
git clone https://github.com/Hosseinasgari1/pishkar.git /opt/pishkar
cd /opt/pishkar
```

### ۳. تنظیم فایل `.env`

```bash
cp .env.baremetal.example .env
nano .env
```

مقادیر مهم در `.env`:
- `SECRET_KEY`: رشته تصادفی طولانی
- `ALLOWED_HOSTS`: دامنه یا IP سرور (مثلاً `1.2.3.4,example.com,localhost,127.0.0.1`)
- `CORS_ALLOWED_ORIGINS` و `CSRF_TRUSTED_ORIGINS`: با پروتکل (`http://1.2.3.4` یا `https://example.com`)
- `JWT_REFRESH_COOKIE_SECURE=False` برای حالت HTTP (بعد از تنظیم SSL به `True` تغییر دهید)
- `DB_ENGINE=sqlite` (آماده و بدون نیاز به نصب دیتابیس) یا `DB_ENGINE=postgres` با مشخصات PostgreSQL

### ۴. اجرای اسکریپت بیلد و راه‌اندازی

```bash
chmod +x deploy/deploy.sh
./deploy/deploy.sh
```

### ۵. فعال‌سازی سرویس Gunicorn، زمان‌بند انقضا و Nginx

```bash
sudo cp deploy/pishkar-backend.service /etc/systemd/system/
sudo cp deploy/pishkar-expire.service /etc/systemd/system/
sudo cp deploy/pishkar-expire.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now pishkar-backend
sudo systemctl enable --now pishkar-expire.timer

sudo cp deploy/nginx-pishkar.conf /etc/nginx/sites-available/pishkar
sudo ln -sf /etc/nginx/sites-available/pishkar /etc/nginx/sites-enabled/pishkar
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
```

### ۶. بررسی وضعیت و آپدیت‌های بعدی

```bash
sudo systemctl status pishkar-backend
curl http://127.0.0.1/api/health/
```

برای آپدیت پس از تغییر کد در Git:

```bash
cd /opt/pishkar
git pull origin main
./deploy/deploy.sh
```

---

## اجرای محلی بدون Docker

### ۱. Backend

```bash
cd backend
python -m venv .venv
# در ویندوز:
.venv\Scripts\activate
# در لینوکس/مک:
# source .venv/bin/activate

pip install -r requirements.txt
```

در صورتی که PostgreSQL محلی در دسترس نیست، تنظیمات `config/settings/dev.py` با `DB_ENGINE=sqlite` (یا بدون تنظیم `POSTGRES_HOST`) به‌صورت خودکار از SQLite استفاده می‌کند؛ در غیر این صورت با تنظیم `DB_ENGINE=postgres` و متغیرهای `POSTGRES_*` به PostgreSQL متصل می‌شود.

```bash
python manage.py migrate
python manage.py loaddata skill_categories job_categories
python manage.py seed_demo_workers
python manage.py runserver
```

> دستور `seed_demo_workers` تعداد ۱۰ نیروی کار تاییدشده نمونه (`worker_sara` تا `worker_maryam` با رمز عبور `DemoPass123!`) را با مهارت «برنامه‌نویسی» می‌سازد.
> دستور `python manage.py expire_invites` نیز برای منقضی‌کردن دعوت‌های گذشته (جهت اتصال به cron/Celery در آینده) در دسترس است.

اجرای تست‌ها:

```bash
python manage.py test -v 2
```

### ۲. Frontend

```bash
cd frontend
npm install
npm run dev
```

بیلد پروداکشن و بررسی TypeScript:

```bash
npm run build
```

---

## متغیرهای محیطی مهم

| متغیر | مقدار پیش‌فرض | توضیح |
|---|---|---|
| `DJANGO_SETTINGS_MODULE` | `config.settings.dev` | انتخاب تنظیمات `dev` یا `prod` |
| `DEBUG` | `True` | در حالت `False` فیلد `dev_code` هرگز برگردانده نمی‌شود |
| `SMS_BACKEND` | `console` | بک‌اند ارسال پیامک (`console` یا مسیر کلاس سفارشی) |
| `OTP_TTL_SECONDS` | `120` | مدت اعتبار کد OTP (ثانیه) |
| `OTP_RESEND_COOLDOWN_SECONDS` | `60` | فاصله زمانی مجاز بین دو ارسال مجدد (ثانیه) |
| `OTP_MAX_ATTEMPTS` | `5` | حداکثر تلاش اشتباه برای هر کد |
| `OTP_HOURLY_RATE` | `10/hour` | سقف ارسال OTP به ازای هر شماره در ساعت |
| `JOB_INVITE_TTL_SECONDS` | `600` | مدت اعتبار دعوت‌نامه کار برای نیروی کار (ثانیه) |
| `JOB_INVITE_BATCH_SIZE` | `3` | حداکثر تعداد دعوت فعال همزمان برای هر درخواست |
| `JOB_MEDIA_STORAGE_BACKEND` | `local` | لایه ذخیره‌سازی مدیا (`local` یا مسیر کلاس Storage سفارشی) |
| `REDIS_URL` | خالی (`InMemory`) | آدرس Redis برای Channels (`redis://redis:6379/0` در Docker) |
| `CHAT_MESSAGE_RATE_LIMIT` | `30` | حداکثر پیام مجاز در دقیقه برای هر کاربر |
| `CHAT_ATTACHMENT_URL_TTL` | `300` | مدت اعتبار لینک امضاشده دانلود فایل چت (ثانیه) |
| `PLATFORM_FEE_PERCENT` | `0` | درصد کمیسیون پلتفرم از مبلغ نهایی (۰ تا ۱۰۰) |
| `PAYMENT_GATEWAY_BACKEND` | `fake` | کلاس درگاه پرداخت (`fake` یا مسیر کلاس درگاه واقعی) |
| `FAKE_GATEWAY_ENABLED` | مطابق `DEBUG` | فعال‌سازی درگاه تستی `/pay/fake` |
| `DEPOSIT_CONFIRM_TIMEOUT_HOURS` | `24` | مهلت تایید/شروع بیعانه (ساعت) |
| `FINAL_RELEASE_AUTO_HOURS` | `72` | مهلت آزادسازی خودکار پس از اعلام اتمام کار (ساعت) |
| `MIN_WITHDRAW_AMOUNT` | `50000` | حداقل مبلغ درخواست برداشت (تومان) |

---

## لایه انتزاعی پیامک (`SmsBackend`)

در مسیر `backend/apps/common/sms.py` کلاس پایه `SmsBackend` تعریف شده است.
برای افزودن سرویس واقعی پیامک در آینده:
1. کلاسی بسازید که از `SmsBackend` ارث‌بری کند و متد `send_otp(self, phone: str, code: str, purpose: str)` را پیاده‌سازی نماید.
2. نام آن را در `SMS_BACKENDS` ثبت کنید یا مسیر کامل کلاس را در متغیر محیطی `SMS_BACKEND` قرار دهید.

> **نکته امنیتی حالت توسعه:** فقط زمانی که `DEBUG=True` و `SMS_BACKEND=console` باشد، پاسخ `register` و `resend-otp` فیلد `dev_code` را برمی‌گرداند و فرانت‌اند آن را در باکس زرد «حالت توسعه» نمایش می‌دهد.

---

## APIهای فاز ۱

| متد | مسیر | توضیح |
|---|---|---|
| `POST` | `/api/auth/register/` | ثبت‌نام (کاربر غیرفعال تا تایید موبایل) + ارسال OTP |
| `POST` | `/api/auth/verify-otp/` | تایید کد ۶ رقمی، فعال‌سازی کاربر، صدور access JWT + cookie httpOnly refresh |
| `POST` | `/api/auth/resend-otp/` | ارسال مجدد OTP با محدودیت ۶۰ ثانیه و سقف ساعتی |
| `POST` | `/api/auth/login/` | ورود با نام کاربری و رمز عبور |
| `POST` | `/api/auth/token/refresh/` | تمدید access token از طریق refresh cookie (با چرخش توکن) |
| `POST` | `/api/auth/logout/` | خروج و باطل‌کردن refresh token |
| `GET/PATCH` | `/api/me/` | دریافت/ویرایش اطلاعات پایه کاربر (تغییر نقش مجاز نیست) |
| `POST` | `/api/me/role/` | انتخاب یک‌باره نقش (`employer` یا `worker`) |
| `GET/PATCH` | `/api/me/profile/` | دریافت و تکمیل پروفایل بر اساس نقش (پشتیبانی از آپلود آواتار) |
| `GET` | `/api/skills/` | دریافت درخت دسته‌بندی مهارت‌ها |

---

## APIهای فاز ۲

### کارفرما (`role=employer`)
| متد | مسیر | توضیح |
|---|---|---|
| `GET` | `/api/categories/` | دسته‌بندی‌های فعال درخواست و متریک‌های آن‌ها |
| `POST` | `/api/requests/` | ایجاد درخواست کار (`draft`) |
| `PATCH` | `/api/requests/{id}/` | ویرایش درخواست تا پیش از شروع جستجو |
| `POST` | `/api/requests/{id}/media/` | آپلود مدیا با بررسی magic bytes و نام فایل UUID |
| `DELETE` | `/api/requests/{id}/media/{mid}/` | حذف مدیا در حالت پیش‌نویس |
| `POST` | `/api/requests/{id}/search/` | شروع جستجو و دعوت حداکثر ۳ نیروی کار |
| `GET` | `/api/requests/` | لیست درخواست‌های کارفرما |
| `GET` | `/api/requests/{id}/` | جزئیات درخواست + نامزدهای پذیرنده (بدون شماره موبایل) |
| `POST` | `/api/requests/{id}/select/` | انتخاب یک یا چند نیروی کار (`{worker_ids: [...]}`) |
| `POST` | `/api/requests/{id}/reject-all/` | رد نامزدهای نمایش‌داده‌شده و شروع راند بعدی |
| `POST` | `/api/requests/{id}/cancel/` | لغو درخواست |

### نیروی کار (`role=worker`)
| متد | مسیر | توضیح |
|---|---|---|
| `GET` | `/api/invites/` | دریافت دعوت‌های `pending` و تاریخچه |
| `GET` | `/api/invites/{id}/` | جزئیات کار و مدیا (بدون اطلاعات تماس کارفرما) |
| `POST` | `/api/invites/{id}/accept/` | پذیرش دعوت |
| `POST` | `/api/invites/{id}/reject/` | رد دعوت و جایگزینی خودکار نیروی بعدی |

---

## APIهای فاز ۳ (اتاق کار، کارگاه و پیام‌رسان)

| متد | مسیر | توضیح |
|---|---|---|
| `GET` | `/api/rooms/` | لیست اتاق‌های کار کاربر با آخرین پیام و تعداد خوانده‌نشده |
| `GET` | `/api/rooms/{id}/` | جزئیات اتاق، خلاصه درخواست و مدیا |
| `GET` | `/api/rooms/{id}/messages/?before=<id>&limit=30` | تاریخچه پیام‌ها با cursor pagination |
| `POST` | `/api/rooms/{id}/messages/` | ارسال پیام متنی (fallback REST) |
| `POST` | `/api/rooms/{id}/attachments/` | آپلود تصویر (تا ۵MB) یا فایل (تا ۱۰MB) با magic bytes |
| `GET` | `/api/rooms/{id}/attachments/{mid}/download/` | دانلود امن ضمیمه فقط برای اعضای اتاق |
| `POST` | `/api/rooms/{id}/read/` | ثبت آخرین پیام خوانده‌شده |
| `GET` | `/api/workshops/{id}/` | نمای کارگاه و اتاق‌هایش (فقط کارفرما) |
| `GET` | `/api/me/unread-count/` | مجموع پیام‌های خوانده‌نشده |
| `WS` | `/ws/rooms/{id}/?token=<jwt>` | کانال بلادرنگ اتاق (`message.new`, `message.read`, `typing`) |
| `WS` | `/ws/me/?token=<jwt>` | کانال زنده badge خوانده‌نشده و آپدیت لیست اتاق‌ها |

---

## APIهای فاز ۴ (کیف پول، پرداخت امانی، برداشت و اختلاف)

| متد | مسیر | توضیح |
|---|---|---|
| `GET` | `/api/wallet/` | موجودی شخصی + تاریخچه تراکنش‌ها (صفحه‌بندی) |
| `POST` | `/api/wallet/topup/` | شروع شارژ درگاه (`Idempotency-Key`) |
| `GET/POST` | `/api/payments/callback/` | بازگشت درگاه و تایید سمت سرور |
| `POST` | `/api/rooms/{id}/payment-requests/` | درخواست بیعانه یا مبلغ نهایی توسط نیروی کار |
| `POST` | `/api/payment-requests/{id}/accept/` | قبول مبلغ توسط کارفرما |
| `POST` | `/api/payment-requests/{id}/fund/` | واریز به کیف پول امانی اتاق (`Idempotency-Key`) |
| `POST` | `/api/rooms/{id}/arrived/` | اعلام حضور نیروی کار |
| `POST` | `/api/rooms/{id}/confirm-arrival/` | تایید حضور و آزادسازی بیعانه (`Idempotency-Key`) |
| `POST` | `/api/rooms/{id}/mark-done/` | اعلام اتمام کار توسط نیروی کار |
| `POST` | `/api/rooms/{id}/release/` | تایید و آزادسازی نهایی با کسر کمیسیون (`Idempotency-Key`) |
| `POST` | `/api/rooms/{id}/cancel/` | لغو پیش از شروع و بازگشت وجه امانی |
| `POST` | `/api/rooms/{id}/disputes/` | ثبت اختلاف و فریز وجه امانی تا تصمیم ادمین |
| `GET` | `/api/rooms/{id}/wallet/` | وضعیت مالی اتاق، درخواست‌ها و اختلاف‌ها |
| `GET/POST` | `/api/withdrawals/` | لیست و ثبت درخواست برداشت با شبا (تایید و پرداخت از Django Admin) |

دستورات مدیریتی فاز ۴:
- `python manage.py reconcile_wallets`: تطبیق `Wallet.balance` با مجموع تراکنش‌های `succeeded`
- `python manage.py process_payment_timeouts`: آزادسازی خودکار ۷۲ ساعته و انقضای بیعانه
