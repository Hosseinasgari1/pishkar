from decimal import Decimal

from django.contrib.auth import get_user_model
from rest_framework import serializers

from apps.jobs.models import (
    CategoryMetric,
    JobCategoryConfig,
    JobInvite,
    JobMedia,
    JobRequest,
)
from apps.profiles.models import SkillCategory

User = get_user_model()


class CategoryMetricSerializer(serializers.ModelSerializer):
    class Meta:
        model = CategoryMetric
        fields = (
            "id",
            "key",
            "label",
            "field_type",
            "options",
            "placeholder",
            "is_required",
            "sort_order",
        )


class JobCategorySerializer(serializers.ModelSerializer):
    metrics = CategoryMetricSerializer(many=True, read_only=True)

    class Meta:
        model = SkillCategory
        fields = (
            "id",
            "name",
            "parent",
            "supports_remote",
            "supports_worker_location",
            "metrics",
        )


def _resolve_job_work_modes(obj: JobRequest) -> list[str]:
    """Return canonical list of selected work modes on a JobRequest."""
    if obj.work_modes:
        return list(obj.work_modes)
    if obj.work_mode == JobRequest.WorkMode.BOTH:
        return [JobRequest.WorkMode.EMPLOYER_GOES, JobRequest.WorkMode.WORKER_COMES]
    return [obj.work_mode] if obj.work_mode else []


class JobMediaSerializer(serializers.ModelSerializer):
    url = serializers.SerializerMethodField()

    class Meta:
        model = JobMedia
        fields = ("id", "kind", "url", "size", "created_at")

    def get_url(self, obj: JobMedia) -> str | None:
        if not obj.file:
            return None
        request = self.context.get("request")
        return request.build_absolute_uri(obj.file.url) if request else obj.file.url


class JobRequestWriteSerializer(serializers.ModelSerializer):
    category = serializers.PrimaryKeyRelatedField(queryset=SkillCategory.objects.all())
    target_worker = serializers.PrimaryKeyRelatedField(
        queryset=User.objects.all(),
        required=False,
        allow_null=True,
    )
    metrics = serializers.DictField(required=False, default=dict)
    work_mode = serializers.ChoiceField(choices=JobRequest.WorkMode.choices, required=False)
    work_modes = serializers.ListField(
        child=serializers.ChoiceField(
            choices=[
                JobRequest.WorkMode.REMOTE,
                JobRequest.WorkMode.EMPLOYER_GOES,
                JobRequest.WorkMode.WORKER_COMES,
            ]
        ),
        required=False,
        allow_empty=False,
    )
    lat = serializers.DecimalField(
        max_digits=9, decimal_places=6, required=False, allow_null=True
    )
    lng = serializers.DecimalField(
        max_digits=9, decimal_places=6, required=False, allow_null=True
    )
    address = serializers.CharField(required=False, allow_null=True, allow_blank=True)

    class Meta:
        model = JobRequest
        fields = (
            "description",
            "category",
            "target_worker",
            "metrics",
            "start_at",
            "workers_needed",
            "is_urgent",
            "work_mode",
            "work_modes",
            "lat",
            "lng",
            "address",
        )

    def validate_target_worker(self, user):
        if user is not None and (not user.is_active or not user.is_phone_verified):
            raise serializers.ValidationError("این متخصص در حال حاضر فعال نیست.")
        return user

    def validate_description(self, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise serializers.ValidationError("توضیحات درخواست کار الزامی است.")
        return cleaned

    def validate_category(self, category: SkillCategory) -> SkillCategory:
        is_enabled = JobCategoryConfig.objects.filter(
            category=category,
            is_active=True,
        ).exists()
        if not is_enabled:
            raise serializers.ValidationError("این دسته‌بندی در حال حاضر فعال نیست.")
        return category

    def validate_workers_needed(self, value: int) -> int:
        if value < 1:
            raise serializers.ValidationError("تعداد نیروی مورد نیاز باید حداقل ۱ نفر باشد.")
        if value > 10:
            raise serializers.ValidationError(
                "حداکثر تعداد نیروی مجاز در حساب عادی ۱۰ نفر است؛ برای تعداد بیشتر حساب کاربری خود را ارتقا دهید."
            )
        return value

    def validate_lat(self, value: Decimal | None) -> Decimal | None:
        if value is not None and (value < Decimal("-90") or value > Decimal("90")):
            raise serializers.ValidationError("عرض جغرافیایی باید بین -90 و 90 باشد.")
        return value

    def validate_lng(self, value: Decimal | None) -> Decimal | None:
        if value is not None and (value < Decimal("-180") or value > Decimal("180")):
            raise serializers.ValidationError("طول جغرافیایی باید بین -180 و 180 باشد.")
        return value

    def validate(self, attrs):
        category = attrs.get("category") or getattr(self.instance, "category", None)
        metrics = attrs.get("metrics")
        if metrics is None and self.instance is not None:
            metrics = self.instance.metrics
        if metrics is None:
            metrics = {}

        if not isinstance(metrics, dict):
            raise serializers.ValidationError({"metrics": "فرمت متریک‌ها باید آبجکت JSON باشد."})

        if category is not None:
            required_metrics = CategoryMetric.objects.filter(
                category=category,
                is_required=True,
            )
            for metric in required_metrics:
                val = metrics.get(metric.key)
                if val is None or (isinstance(val, str) and not val.strip()):
                    raise serializers.ValidationError(
                        {"metrics": f"تکمیل فیلد «{metric.label}» الزامی است."}
                    )

        lat_val = attrs.get("lat", getattr(self.instance, "lat", None))
        lng_val = attrs.get("lng", getattr(self.instance, "lng", None))
        if (lat_val is None) != (lng_val is None):
            raise serializers.ValidationError(
                {"lat": "مختصات باید شامل هر دو مقدار عرض و طول جغرافیایی باشد."}
            )

        if "address" in attrs and isinstance(attrs["address"], str):
            attrs["address"] = attrs["address"].strip() or None

        raw_work_modes = attrs.get("work_modes")
        raw_work_mode = attrs.get("work_mode")

        if raw_work_modes is not None:
            modes = list(dict.fromkeys(raw_work_modes))
            if (
                JobRequest.WorkMode.REMOTE in modes
                and category is not None
                and not category.supports_remote
            ):
                raise serializers.ValidationError(
                    {"work_modes": "برای این دسته‌بندی امکان انتخاب دورکاری وجود ندارد."}
                )
            attrs["work_modes"] = modes
            if modes == [JobRequest.WorkMode.REMOTE]:
                attrs["work_mode"] = JobRequest.WorkMode.REMOTE
            elif (
                JobRequest.WorkMode.EMPLOYER_GOES in modes
                and JobRequest.WorkMode.WORKER_COMES in modes
            ):
                attrs["work_mode"] = JobRequest.WorkMode.BOTH
            elif JobRequest.WorkMode.EMPLOYER_GOES in modes:
                attrs["work_mode"] = JobRequest.WorkMode.EMPLOYER_GOES
            else:
                attrs["work_mode"] = JobRequest.WorkMode.WORKER_COMES

            if JobRequest.WorkMode.WORKER_COMES not in modes:
                attrs["lat"] = None
                attrs["lng"] = None
                attrs["address"] = None
        elif raw_work_mode is not None:
            if (
                raw_work_mode == JobRequest.WorkMode.REMOTE
                and category is not None
                and not category.supports_remote
            ):
                raise serializers.ValidationError(
                    {"work_mode": "برای این دسته‌بندی امکان انتخاب دورکاری وجود ندارد."}
                )
            if raw_work_mode == JobRequest.WorkMode.BOTH:
                attrs["work_modes"] = [
                    JobRequest.WorkMode.EMPLOYER_GOES,
                    JobRequest.WorkMode.WORKER_COMES,
                ]
            else:
                attrs["work_modes"] = [raw_work_mode]
        elif self.instance is None:
            raise serializers.ValidationError(
                {"work_modes": "حداقل یک نحوه انجام کار باید انتخاب شود."}
            )

        target_worker = attrs.get(
            "target_worker",
            getattr(self.instance, "target_worker", None),
        )
        request = self.context.get("request")
        if (
            target_worker is not None
            and request is not None
            and getattr(request, "user", None) is not None
            and target_worker.id == request.user.id
        ):
            raise serializers.ValidationError(
                {"target_worker": "نمی‌توانید برای خودتان سفارش کار مستقیم ثبت کنید."}
            )
        if target_worker is not None:
            attrs["workers_needed"] = 1

        attrs["metrics"] = metrics
        return attrs


class EmployerCandidateSerializer(serializers.ModelSerializer):
    """Candidate representation for employers (strictly excludes contact/phone info)."""

    invite_id = serializers.IntegerField(source="id", read_only=True)
    worker_id = serializers.IntegerField(source="worker.id", read_only=True)
    full_name = serializers.SerializerMethodField()
    headline = serializers.SerializerMethodField()
    city = serializers.SerializerMethodField()
    avatar = serializers.SerializerMethodField()
    bio = serializers.SerializerMethodField()
    is_verified = serializers.SerializerMethodField()
    skills = serializers.SerializerMethodField()
    work_modes = serializers.SerializerMethodField()
    portfolio_count = serializers.SerializerMethodField()
    credentials_count = serializers.SerializerMethodField()
    room_id = serializers.SerializerMethodField()

    class Meta:
        model = JobInvite
        fields = (
            "invite_id",
            "worker_id",
            "full_name",
            "headline",
            "city",
            "avatar",
            "bio",
            "is_verified",
            "skills",
            "work_modes",
            "portfolio_count",
            "credentials_count",
            "room_id",
            "status",
            "round",
            "responded_at",
        )

    def get_full_name(self, obj: JobInvite) -> str:
        profile = getattr(obj.worker, "profile", None)
        return profile.full_name if profile and profile.full_name else "نیروی کار"

    def get_headline(self, obj: JobInvite) -> str:
        profile = getattr(obj.worker, "profile", None)
        return profile.headline if profile else ""

    def get_city(self, obj: JobInvite) -> str:
        profile = getattr(obj.worker, "profile", None)
        return profile.city if profile else ""

    def get_avatar(self, obj: JobInvite) -> str | None:
        profile = getattr(obj.worker, "profile", None)
        if not profile or not profile.avatar:
            return None
        request = self.context.get("request")
        return request.build_absolute_uri(profile.avatar.url) if request else profile.avatar.url

    def get_bio(self, obj: JobInvite) -> str:
        profile = getattr(obj.worker, "profile", None)
        return profile.bio if profile else ""

    def get_is_verified(self, obj: JobInvite) -> bool:
        profile = getattr(obj.worker, "profile", None)
        return bool(obj.worker.is_phone_verified and profile and profile.is_completed)

    def get_skills(self, obj: JobInvite) -> list[dict]:
        worker_profile = getattr(obj.worker, "worker_profile", None)
        if not worker_profile:
            return []
        return [{"id": s.id, "name": s.name} for s in worker_profile.skills.all()]

    def get_work_modes(self, obj: JobInvite) -> list[str]:
        worker_profile = getattr(obj.worker, "worker_profile", None)
        return worker_profile.work_modes if worker_profile else []

    def get_portfolio_count(self, obj: JobInvite) -> int:
        return len(obj.worker.portfolio_items.all())

    def get_credentials_count(self, obj: JobInvite) -> int:
        return len(obj.worker.credentials.all())

    def get_room_id(self, obj: JobInvite) -> int | None:
        if obj.status != JobInvite.Status.SELECTED:
            return None
        from apps.chat.models import WorkRoom

        room = WorkRoom.objects.filter(request_id=obj.request_id, worker_id=obj.worker_id).only("id").first()
        return room.id if room else None


class EmployerJobRequestSerializer(serializers.ModelSerializer):
    category = serializers.SerializerMethodField()
    target_worker = serializers.SerializerMethodField()
    work_modes = serializers.SerializerMethodField()
    media = JobMediaSerializer(many=True, read_only=True)
    candidates = serializers.SerializerMethodField()
    accepted_count = serializers.SerializerMethodField()
    pending_count = serializers.SerializerMethodField()
    workshop_id = serializers.SerializerMethodField()
    room_id = serializers.SerializerMethodField()

    class Meta:
        model = JobRequest
        fields = (
            "id",
            "description",
            "category",
            "target_worker",
            "metrics",
            "start_at",
            "workers_needed",
            "is_urgent",
            "work_mode",
            "work_modes",
            "lat",
            "lng",
            "address",
            "status",
            "current_round",
            "media",
            "candidates",
            "accepted_count",
            "pending_count",
            "workshop_id",
            "room_id",
            "created_at",
            "updated_at",
        )

    def get_category(self, obj: JobRequest) -> dict:
        return {"id": obj.category_id, "name": obj.category.name}

    def get_target_worker(self, obj: JobRequest) -> dict | None:
        if obj.target_worker_id is None or obj.target_worker is None:
            return None
        profile = getattr(obj.target_worker, "profile", None)
        avatar_url = None
        if profile and profile.avatar:
            request = self.context.get("request")
            avatar_url = request.build_absolute_uri(profile.avatar.url) if request else profile.avatar.url
        return {
            "id": obj.target_worker_id,
            "full_name": (profile.full_name if profile and profile.full_name else "کاربر پیشکار"),
            "avatar": avatar_url,
        }

    def get_work_modes(self, obj: JobRequest) -> list[str]:
        return _resolve_job_work_modes(obj)

    def get_candidates(self, obj: JobRequest) -> list[dict]:
        # Show accepted (and selected when matched) candidates live as they respond.
        visible_statuses = (
            [JobInvite.Status.SELECTED]
            if obj.status == JobRequest.Status.MATCHED
            else [JobInvite.Status.ACCEPTED]
        )
        invites = [
            inv for inv in obj.invites.all() if inv.status in visible_statuses
        ]
        invites.sort(key=lambda inv: (inv.responded_at or inv.created_at, inv.id))
        return EmployerCandidateSerializer(
            invites,
            many=True,
            context=self.context,
        ).data

    def get_accepted_count(self, obj: JobRequest) -> int:
        return sum(1 for inv in obj.invites.all() if inv.status == JobInvite.Status.ACCEPTED)

    def get_pending_count(self, obj: JobRequest) -> int:
        return sum(1 for inv in obj.invites.all() if inv.status == JobInvite.Status.PENDING)

    def get_workshop_id(self, obj: JobRequest) -> int | None:
        if obj.status != JobRequest.Status.MATCHED:
            return None
        from apps.chat.models import Workshop

        ws = Workshop.objects.filter(request_id=obj.id).only("id").first()
        return ws.id if ws else None

    def get_room_id(self, obj: JobRequest) -> int | None:
        if obj.status != JobRequest.Status.MATCHED:
            return None
        from apps.chat.models import WorkRoom

        rooms = list(WorkRoom.objects.filter(request_id=obj.id).only("id", "workshop_id")[:2])
        if len(rooms) == 1 and rooms[0].workshop_id is None:
            return rooms[0].id
        return None


class SelectWorkersSerializer(serializers.Serializer):
    worker_ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1),
        allow_empty=False,
    )


class WorkerInviteJobSerializer(serializers.ModelSerializer):
    """JobRequest details exposed to invited workers (no employer contact info)."""

    category = serializers.SerializerMethodField()
    work_modes = serializers.SerializerMethodField()
    media = JobMediaSerializer(many=True, read_only=True)

    class Meta:
        model = JobRequest
        fields = (
            "id",
            "description",
            "category",
            "metrics",
            "start_at",
            "workers_needed",
            "is_urgent",
            "work_mode",
            "work_modes",
            "lat",
            "lng",
            "address",
            "status",
            "media",
            "created_at",
        )

    def get_category(self, obj: JobRequest) -> dict:
        return {"id": obj.category_id, "name": obj.category.name}

    def get_work_modes(self, obj: JobRequest) -> list[str]:
        return _resolve_job_work_modes(obj)


class WorkerInviteSerializer(serializers.ModelSerializer):
    job = WorkerInviteJobSerializer(source="request", read_only=True)
    room_id = serializers.SerializerMethodField()

    class Meta:
        model = JobInvite
        fields = (
            "id",
            "round",
            "status",
            "created_at",
            "expires_at",
            "responded_at",
            "room_id",
            "job",
        )

    def get_room_id(self, obj: JobInvite) -> int | None:
        if obj.status != JobInvite.Status.SELECTED:
            return None
        from apps.chat.models import WorkRoom

        room = (
            WorkRoom.objects.filter(request_id=obj.request_id, worker_id=obj.worker_id)
            .only("id")
            .first()
        )
        return room.id if room else None


class ExploreJobSerializer(serializers.ModelSerializer):
    """Open job request visible in worker search/explore (excludes employer contact info)."""

    category = serializers.SerializerMethodField()
    work_modes = serializers.SerializerMethodField()
    media = JobMediaSerializer(many=True, read_only=True)
    is_skill_match = serializers.SerializerMethodField()
    my_invite_id = serializers.SerializerMethodField()
    my_invite_status = serializers.SerializerMethodField()

    class Meta:
        model = JobRequest
        fields = (
            "id",
            "description",
            "category",
            "metrics",
            "start_at",
            "workers_needed",
            "is_urgent",
            "work_mode",
            "work_modes",
            "lat",
            "lng",
            "address",
            "status",
            "media",
            "created_at",
            "is_skill_match",
            "my_invite_id",
            "my_invite_status",
        )

    def get_category(self, obj: JobRequest) -> dict:
        return {"id": obj.category_id, "name": obj.category.name}

    def get_work_modes(self, obj: JobRequest) -> list[str]:
        return _resolve_job_work_modes(obj)

    def get_is_skill_match(self, obj: JobRequest) -> bool:
        skill_ids = self.context.get("worker_skill_ids") or set()
        return obj.category_id in skill_ids

    def get_my_invite_id(self, obj: JobRequest) -> int | None:
        invites_map = self.context.get("invites_by_request") or {}
        inv = invites_map.get(obj.id)
        return inv.id if inv else None

    def get_my_invite_status(self, obj: JobRequest) -> str | None:
        invites_map = self.context.get("invites_by_request") or {}
        inv = invites_map.get(obj.id)
        return inv.status if inv else None
