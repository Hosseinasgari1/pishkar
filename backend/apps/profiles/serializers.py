from decimal import Decimal, InvalidOperation

from django.db.models import Q
from rest_framework import serializers

from apps.accounts.models import User
from apps.common.utils import normalize_iranian_legal_id, normalize_iranian_national_code
from apps.profiles.models import (
    ColleagueCollaborationOffer,
    ColleagueConnection,
    EmployerProfile,
    PortfolioItem,
    Profile,
    SkillCategory,
    UserFollow,
    WorkerCredential,
    WorkerProfile,
    WorkerSkillSetting,
)


class SkillCategoryChildSerializer(serializers.ModelSerializer):
    class Meta:
        model = SkillCategory
        fields = ("id", "name", "parent", "supports_remote", "supports_worker_location")


class SkillCategoryTreeSerializer(serializers.ModelSerializer):
    children = SkillCategoryChildSerializer(many=True, read_only=True)

    class Meta:
        model = SkillCategory
        fields = ("id", "name", "parent", "supports_remote", "supports_worker_location", "children")


class MePatchSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ("first_name", "last_name", "email")


class RoleSelectSerializer(serializers.Serializer):
    role = serializers.ChoiceField(choices=User.Role.choices)


class ProfileUpdateSerializer(serializers.Serializer):
    full_name = serializers.CharField(max_length=150)
    national_code = serializers.CharField(required=False, allow_null=True, allow_blank=True)
    legal_national_id = serializers.CharField(required=False, allow_null=True, allow_blank=True)
    city = serializers.CharField(max_length=100, required=False, allow_blank=True, default="")
    headline = serializers.CharField(max_length=120, required=False, allow_blank=True, default="")
    bio = serializers.CharField(required=False, allow_blank=True, default="")
    avatar = serializers.ImageField(required=False, allow_null=True)
    remove_avatar = serializers.BooleanField(required=False, default=False)
    cover_image = serializers.ImageField(required=False, allow_null=True)
    remove_cover = serializers.BooleanField(required=False, default=False)

    # Worker fields
    skill_ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1),
        required=False,
        allow_empty=True,
    )
    work_modes = serializers.ListField(
        child=serializers.ChoiceField(choices=WorkerProfile.WorkMode.choices),
        required=False,
        allow_empty=True,
    )
    location = serializers.DictField(required=False, allow_null=True)

    # Employer fields
    company_name = serializers.CharField(
        max_length=150, required=False, allow_blank=True, default=""
    )

    def validate_full_name(self, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise serializers.ValidationError("نام و نام خانوادگی الزامی است.")
        return cleaned

    def validate_national_code(self, value):
        if value is None:
            return None
        cleaned = str(value).strip()
        if not cleaned:
            return None
        try:
            normalized = normalize_iranian_national_code(cleaned)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc)) from exc

        return normalized

    def validate_legal_national_id(self, value):
        if value is None:
            return None
        cleaned = str(value).strip()
        if not cleaned:
            return None
        try:
            normalized = normalize_iranian_legal_id(cleaned)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc)) from exc

        user = self.context.get("user")
        dup_qs = Profile.objects.filter(legal_national_id=normalized)
        if user is not None:
            dup_qs = dup_qs.exclude(user=user)
        if dup_qs.exists():
            raise serializers.ValidationError("این شناسه ملی شرکت قبلاً در سامانه ثبت شده است.")
        return normalized

    def validate_city(self, value: str) -> str:
        return value.strip()

    def validate_location(self, value):
        return _parse_location_coords(value)

    def validate(self, attrs):
        update_worker: bool = bool(self.context.get("update_worker", False))
        profile: Profile | None = self.context.get("profile")

        if profile is not None and not profile.is_completed:
            if profile.person_type == Profile.PersonType.LEGAL:
                if not (attrs.get("legal_national_id") or profile.legal_national_id):
                    raise serializers.ValidationError(
                        {"legal_national_id": "وارد کردن شناسه ملی ۱۱ رقمی شرکت الزامی است."}
                    )
            elif not (attrs.get("national_code") or profile.national_code):
                raise serializers.ValidationError(
                    {"national_code": "وارد کردن کد ملی ۱۰ رقمی الزامی است."}
                )

        if update_worker:
            skill_ids = attrs.get("skill_ids", [])
            if not skill_ids:
                raise serializers.ValidationError(
                    {"skill_ids": "حداقل یک مهارت باید انتخاب شود."}
                )
            unique_skill_ids = list(dict.fromkeys(skill_ids))
            existing_skills = list(SkillCategory.objects.filter(id__in=unique_skill_ids))
            if len(existing_skills) != len(unique_skill_ids):
                raise serializers.ValidationError(
                    {"skill_ids": "یک یا چند مهارت انتخاب‌شده معتبر نیست."}
                )
            attrs["skills_objs"] = existing_skills

            work_modes = attrs.get("work_modes", [])
            if not work_modes:
                raise serializers.ValidationError(
                    {"work_modes": "حداقل یک نحوه همکاری (حضوری یا دورکاری) باید انتخاب شود."}
                )
            attrs["work_modes"] = list(dict.fromkeys(work_modes))

        return attrs


def _parse_location_coords(value):
    if value is None or value == {}:
        return None
    if not isinstance(value, dict) or "lat" not in value or "lng" not in value:
        raise serializers.ValidationError("مختصات باید شامل lat و lng باشد.")
    try:
        lat = Decimal(str(value["lat"]))
        lng = Decimal(str(value["lng"]))
    except (InvalidOperation, TypeError, ValueError) as exc:
        raise serializers.ValidationError("مقادیر lat و lng باید عددی معتبر باشند.") from exc

    if lat < Decimal("-90") or lat > Decimal("90"):
        raise serializers.ValidationError("عرض جغرافیایی (lat) باید بین -90 و 90 باشد.")
    if lng < Decimal("-180") or lng > Decimal("180"):
        raise serializers.ValidationError("طول جغرافیایی (lng) باید بین -180 و 180 باشد.")

    return {
        "lat": lat.quantize(Decimal("0.000001")),
        "lng": lng.quantize(Decimal("0.000001")),
    }


class WorkerSkillSettingSerializer(serializers.ModelSerializer):
    skill_id = serializers.IntegerField(source="skill.id", read_only=True)
    skill_name = serializers.CharField(source="skill.name", read_only=True)
    parent_name = serializers.SerializerMethodField()
    supports_remote = serializers.BooleanField(source="skill.supports_remote", read_only=True)
    supports_worker_location = serializers.BooleanField(
        source="skill.supports_worker_location", read_only=True
    )
    location = serializers.SerializerMethodField()

    class Meta:
        model = WorkerSkillSetting
        fields = (
            "id",
            "skill_id",
            "skill_name",
            "parent_name",
            "supports_remote",
            "supports_worker_location",
            "work_modes",
            "location",
        )

    def get_parent_name(self, obj: WorkerSkillSetting) -> str | None:
        return obj.skill.parent.name if obj.skill.parent_id else None

    def get_location(self, obj: WorkerSkillSetting) -> dict | None:
        if obj.latitude is None or obj.longitude is None:
            return None
        return {"lat": float(obj.latitude), "lng": float(obj.longitude)}


class WorkerSkillSettingUpsertSerializer(serializers.Serializer):
    skill_id = serializers.IntegerField(min_value=1)
    work_modes = serializers.ListField(
        child=serializers.ChoiceField(choices=WorkerSkillSetting.SkillWorkMode.choices),
        allow_empty=False,
    )
    location = serializers.DictField(required=False, allow_null=True)

    def validate_location(self, value):
        return _parse_location_coords(value)

    def validate(self, attrs):
        skill = SkillCategory.objects.filter(id=attrs["skill_id"]).first()
        if skill is None:
            raise serializers.ValidationError({"skill_id": "مهارت انتخاب‌شده معتبر نیست."})

        modes = list(dict.fromkeys(attrs.get("work_modes") or []))
        if not modes:
            raise serializers.ValidationError({"work_modes": "حداقل یک شیوه همکاری انتخاب کنید."})

        if (
            WorkerSkillSetting.SkillWorkMode.WORKER_LOCATION in modes
            and not skill.supports_worker_location
        ):
            raise serializers.ValidationError(
                {"work_modes": "این مهارت امکان ارائه در موقعیت نیروی کار را ندارد."}
            )
        if WorkerSkillSetting.SkillWorkMode.REMOTE in modes and not skill.supports_remote:
            raise serializers.ValidationError(
                {"work_modes": "این مهارت امکان انجام به‌صورت دورکاری را ندارد."}
            )

        if WorkerSkillSetting.SkillWorkMode.WORKER_LOCATION not in modes:
            attrs["location"] = None

        attrs["skill_obj"] = skill
        attrs["work_modes"] = modes
        return attrs


def sync_worker_profile_from_settings(worker_profile: WorkerProfile) -> None:
    """Keep aggregate WorkerProfile skills, work_modes, and location synced with WorkerSkillSetting rows."""
    settings_list = list(
        WorkerSkillSetting.objects.filter(worker_profile=worker_profile).select_related("skill")
    )
    worker_profile.skills.set([entry.skill for entry in settings_list])

    agg_modes: list[str] = []
    if any(
        m in (entry.work_modes or [])
        for entry in settings_list
        for m in (
            WorkerSkillSetting.SkillWorkMode.EMPLOYER_LOCATION,
            WorkerSkillSetting.SkillWorkMode.WORKER_LOCATION,
        )
    ):
        agg_modes.append(WorkerProfile.WorkMode.ONSITE)
    if any(
        WorkerSkillSetting.SkillWorkMode.REMOTE in (entry.work_modes or [])
        for entry in settings_list
    ):
        agg_modes.append(WorkerProfile.WorkMode.REMOTE)

    worker_profile.work_modes = agg_modes
    loc_entry = next(
        (
            entry
            for entry in reversed(settings_list)
            if WorkerSkillSetting.SkillWorkMode.WORKER_LOCATION in (entry.work_modes or [])
            and entry.latitude is not None
            and entry.longitude is not None
        ),
        None,
    )
    if loc_entry is not None:
        worker_profile.latitude = loc_entry.latitude
        worker_profile.longitude = loc_entry.longitude
    else:
        worker_profile.latitude = None
        worker_profile.longitude = None
    worker_profile.save(update_fields=["work_modes", "latitude", "longitude"])


def _abs_media_url(file_field, request=None) -> str | None:
    if not file_field:
        return None
    return request.build_absolute_uri(file_field.url) if request else file_field.url


class PortfolioItemSerializer(serializers.ModelSerializer):
    image = serializers.SerializerMethodField()
    video = serializers.SerializerMethodField()
    skill_id = serializers.SerializerMethodField()
    skill_name = serializers.SerializerMethodField()
    employer_id = serializers.SerializerMethodField()
    employer_name = serializers.SerializerMethodField()
    employer_username = serializers.SerializerMethodField()
    employer_confirmation_status_label = serializers.SerializerMethodField()

    class Meta:
        model = PortfolioItem
        fields = (
            "id",
            "kind",
            "title",
            "description",
            "image",
            "video",
            "price",
            "skill_id",
            "skill_name",
            "progress_percent",
            "work_location_mode",
            "lat",
            "lng",
            "employer_id",
            "employer_name",
            "employer_username",
            "employer_confirmation_status",
            "employer_confirmation_status_label",
            "employer_responded_at",
            "is_pishkar_project",
            "views_count",
            "created_at",
        )

    def get_image(self, obj: PortfolioItem) -> str | None:
        return _abs_media_url(obj.image, self.context.get("request"))

    def get_video(self, obj: PortfolioItem) -> str | None:
        return _abs_media_url(obj.video, self.context.get("request"))

    def get_skill_id(self, obj: PortfolioItem) -> int | None:
        return obj.skill_id

    def get_skill_name(self, obj: PortfolioItem) -> str | None:
        return obj.skill.name if obj.skill_id and obj.skill else None

    def get_employer_id(self, obj: PortfolioItem) -> int | None:
        return obj.employer_id

    def get_employer_name(self, obj: PortfolioItem) -> str | None:
        if not obj.employer_id or not obj.employer:
            return None
        profile = getattr(obj.employer, "profile", None)
        return profile.full_name if profile and profile.full_name else obj.employer.username

    def get_employer_username(self, obj: PortfolioItem) -> str | None:
        request = self.context.get("request")
        if request is not None and getattr(request.user, "id", None) == obj.user_id and obj.employer_id:
            return obj.employer.username
        return None

    def get_employer_confirmation_status_label(self, obj: PortfolioItem) -> str:
        return obj.get_employer_confirmation_status_display()


class PortfolioItemCreateSerializer(serializers.ModelSerializer):
    title = serializers.CharField(max_length=150, required=False, allow_blank=True, default="")
    skill_id = serializers.PrimaryKeyRelatedField(
        queryset=SkillCategory.objects.all(),
        source="skill",
        required=False,
        allow_null=True,
    )
    employer_username = serializers.CharField(
        max_length=150,
        required=False,
        allow_blank=True,
        write_only=True,
        default="",
    )
    lat = serializers.DecimalField(max_digits=9, decimal_places=6, required=False, allow_null=True)
    lng = serializers.DecimalField(max_digits=9, decimal_places=6, required=False, allow_null=True)

    class Meta:
        model = PortfolioItem
        fields = (
            "kind",
            "title",
            "description",
            "image",
            "video",
            "price",
            "skill_id",
            "progress_percent",
            "work_location_mode",
            "lat",
            "lng",
            "employer_username",
            "is_pishkar_project",
        )

    def validate_title(self, value: str) -> str:
        return value.strip()

    def validate_description(self, value: str) -> str:
        return value.strip()

    def validate_progress_percent(self, value: int) -> int:
        if value < 0 or value > 100:
            raise serializers.ValidationError("درصد پیشرفت کار باید بین ۰ تا ۱۰۰ باشد.")
        return value

    def validate_lat(self, value: Decimal | None) -> Decimal | None:
        if value is not None and (value < Decimal("-90") or value > Decimal("90")):
            raise serializers.ValidationError("عرض جغرافیایی نامعتبر است.")
        return value

    def validate_lng(self, value: Decimal | None) -> Decimal | None:
        if value is not None and (value < Decimal("-180") or value > Decimal("180")):
            raise serializers.ValidationError("طول جغرافیایی نامعتبر است.")
        return value

    def validate_video(self, value):
        if value is not None:
            from apps.jobs.media import validate_uploaded_media

            validated = validate_uploaded_media(value, requested_kind="video")
            value.name = f"workcase.{validated.extension}"
        return value

    def validate(self, attrs):
        kind = attrs.get("kind") or PortfolioItem.Kind.PORTFOLIO
        title = (attrs.get("title") or "").strip()
        description = (attrs.get("description") or "").strip()
        image = attrs.get("image")
        video = attrs.get("video")
        skill = attrs.get("skill")
        raw_employer = attrs.pop("employer_username", "") or ""
        employer_username = raw_employer.strip().lstrip("@")
        work_location_mode = attrs.get("work_location_mode") or ""
        lat = attrs.get("lat")
        lng = attrs.get("lng")
        request = self.context.get("request")
        current_user = getattr(request, "user", None)

        if kind == PortfolioItem.Kind.PRODUCT:
            if not title:
                raise serializers.ValidationError({"title": "عنوان محصول الزامی است."})
            if not image:
                raise serializers.ValidationError({"image": "انتخاب تصویر برای محصول الزامی است."})
            attrs["lat"] = None
            attrs["lng"] = None
            attrs["work_location_mode"] = ""
            attrs["is_pishkar_project"] = False
            attrs["employer_confirmation_status"] = PortfolioItem.EmployerConfirmationStatus.NONE
            return attrs

        # Unified Work Case (kind == 'portfolio')
        if not image and not video and not description:
            raise serializers.ValidationError(
                {"description": "حداقل یک تصویر، ویدیو یا توضیحات برای پرونده کاری وارد کنید."}
            )

        if (lat is None) != (lng is None):
            raise serializers.ValidationError(
                {"lat": "مختصات باید شامل هر دو مقدار عرض و طول جغرافیایی باشد."}
            )
        if work_location_mode != PortfolioItem.WorkLocationMode.MAP:
            attrs["lat"] = None
            attrs["lng"] = None

        if employer_username:
            employer = (
                User.objects.filter(
                    username__iexact=employer_username,
                    is_active=True,
                    is_phone_verified=True,
                )
                .select_related("profile")
                .first()
            )
            if employer is None:
                raise serializers.ValidationError(
                    {"employer_username": "کارفرمایی با این نام کاربری یافت نشد."}
                )
            if current_user is not None and employer.id == current_user.id:
                raise serializers.ValidationError(
                    {"employer_username": "نمی‌توانید خودتان را به‌عنوان کارفرما وارد کنید."}
                )
            attrs["employer"] = employer
            attrs["employer_confirmation_status"] = PortfolioItem.EmployerConfirmationStatus.PENDING
        else:
            attrs["employer_confirmation_status"] = PortfolioItem.EmployerConfirmationStatus.NONE

        if not title:
            if description:
                attrs["title"] = description[:80].strip()
            elif skill is not None:
                attrs["title"] = skill.name
            else:
                attrs["title"] = "پرونده کاری"
        else:
            attrs["title"] = title

        return attrs


class WorkerCredentialSerializer(serializers.ModelSerializer):
    document_image = serializers.SerializerMethodField()
    skill_id = serializers.SerializerMethodField()
    skill_name = serializers.SerializerMethodField()
    credential_type_label = serializers.SerializerMethodField()
    tracking_code = serializers.SerializerMethodField()
    endorser_username = serializers.SerializerMethodField()
    endorser_name = serializers.SerializerMethodField()
    verification_status_label = serializers.SerializerMethodField()

    class Meta:
        model = WorkerCredential
        fields = (
            "id",
            "skill_id",
            "skill_name",
            "kind",
            "credential_type",
            "credential_type_label",
            "tracking_code",
            "endorser_username",
            "endorser_name",
            "verification_status",
            "verification_status_label",
            "responded_at",
            "title",
            "organization",
            "period",
            "description",
            "document_image",
            "created_at",
        )

    def get_document_image(self, obj: WorkerCredential) -> str | None:
        return _abs_media_url(obj.document_image, self.context.get("request"))

    def get_skill_id(self, obj: WorkerCredential) -> int | None:
        return obj.skill_id

    def get_skill_name(self, obj: WorkerCredential) -> str | None:
        return obj.skill.name if obj.skill_id and obj.skill else None

    def get_credential_type_label(self, obj: WorkerCredential) -> str:
        return obj.get_credential_type_display() if obj.credential_type else ""

    def get_tracking_code(self, obj: WorkerCredential) -> str:
        request = self.context.get("request")
        if request is not None and getattr(request.user, "id", None) == obj.user_id:
            return obj.tracking_code
        return ""

    def get_endorser_username(self, obj: WorkerCredential) -> str | None:
        request = self.context.get("request")
        if request is not None and getattr(request.user, "id", None) == obj.user_id and obj.endorser_id:
            return obj.endorser.username
        return None

    def get_endorser_name(self, obj: WorkerCredential) -> str | None:
        if not obj.endorser_id or not obj.endorser:
            return None
        profile = getattr(obj.endorser, "profile", None)
        return (profile.full_name if profile and profile.full_name else obj.endorser.username)

    def get_verification_status_label(self, obj: WorkerCredential) -> str:
        return obj.get_verification_status_display()


class IncomingWorkCaseConfirmationSerializer(serializers.ModelSerializer):
    worker_id = serializers.IntegerField(source="user.id", read_only=True)
    worker_name = serializers.SerializerMethodField()
    worker_username = serializers.CharField(source="user.username", read_only=True)
    worker_avatar = serializers.SerializerMethodField()
    skill_name = serializers.SerializerMethodField()
    image = serializers.SerializerMethodField()
    video = serializers.SerializerMethodField()

    class Meta:
        model = PortfolioItem
        fields = (
            "id",
            "worker_id",
            "worker_name",
            "worker_username",
            "worker_avatar",
            "skill_name",
            "title",
            "description",
            "image",
            "video",
            "progress_percent",
            "is_pishkar_project",
            "employer_confirmation_status",
            "created_at",
            "employer_responded_at",
        )

    def get_worker_name(self, obj: PortfolioItem) -> str:
        profile = getattr(obj.user, "profile", None)
        return profile.full_name if profile and profile.full_name else obj.user.username

    def get_worker_avatar(self, obj: PortfolioItem) -> str | None:
        profile = getattr(obj.user, "profile", None)
        if not profile or not profile.avatar:
            return None
        return _abs_media_url(profile.avatar, self.context.get("request"))

    def get_skill_name(self, obj: PortfolioItem) -> str | None:
        return obj.skill.name if obj.skill_id and obj.skill else None

    def get_image(self, obj: PortfolioItem) -> str | None:
        return _abs_media_url(obj.image, self.context.get("request"))

    def get_video(self, obj: PortfolioItem) -> str | None:
        return _abs_media_url(obj.video, self.context.get("request"))


class WorkerCredentialCreateSerializer(serializers.ModelSerializer):
    skill_id = serializers.PrimaryKeyRelatedField(
        queryset=SkillCategory.objects.all(),
        source="skill",
        required=False,
        allow_null=True,
    )
    title = serializers.CharField(max_length=150, required=False, allow_blank=True, default="")
    credential_type = serializers.ChoiceField(
        choices=WorkerCredential.CredentialType.choices,
        required=False,
        allow_blank=True,
        default="",
    )
    tracking_code = serializers.CharField(
        max_length=120,
        required=False,
        allow_blank=True,
        default="",
    )
    endorser_username = serializers.CharField(
        max_length=150,
        required=False,
        allow_blank=True,
        write_only=True,
        default="",
    )

    class Meta:
        model = WorkerCredential
        fields = (
            "skill_id",
            "kind",
            "credential_type",
            "tracking_code",
            "endorser_username",
            "title",
            "organization",
            "period",
            "description",
            "document_image",
        )

    def validate_title(self, value: str) -> str:
        return value.strip()

    def validate_organization(self, value: str) -> str:
        return value.strip()

    def validate_period(self, value: str) -> str:
        return value.strip()

    def validate_description(self, value: str) -> str:
        return value.strip()

    def validate(self, attrs):
        credential_type = attrs.get("credential_type") or ""
        tracking_code = (attrs.get("tracking_code") or "").strip()
        raw_endorser = attrs.pop("endorser_username", "") or ""
        endorser_username = raw_endorser.strip().lstrip("@")
        skill = attrs.get("skill")
        request = self.context.get("request")
        current_user = getattr(request, "user", None)

        if credential_type in (
            WorkerCredential.CredentialType.UNIVERSITY_DEGREE,
            WorkerCredential.CredentialType.BUSINESS_LICENSE,
            WorkerCredential.CredentialType.TECHNICAL_CERT,
        ):
            if skill is None:
                raise serializers.ValidationError({"skill_id": "انتخاب مهارت الزامی است."})
            if not tracking_code:
                raise serializers.ValidationError({"tracking_code": "کد پیگیری مدرک الزامی است."})
            attrs["tracking_code"] = tracking_code
            attrs["kind"] = WorkerCredential.Kind.CERTIFICATE
            attrs["verification_status"] = WorkerCredential.VerificationStatus.VERIFIED
            if not attrs.get("title"):
                attrs["title"] = WorkerCredential.CredentialType(credential_type).label
            return attrs

        if credential_type == WorkerCredential.CredentialType.PEER_ENDORSEMENT:
            if skill is None:
                raise serializers.ValidationError({"skill_id": "انتخاب مهارت الزامی است."})
            if not endorser_username:
                raise serializers.ValidationError(
                    {"endorser_username": "نام کاربری نیروی کار تاییدکننده الزامی است."}
                )

            endorser = (
                User.objects.filter(
                    username__iexact=endorser_username,
                    is_active=True,
                    is_phone_verified=True,
                )
                .select_related("profile", "worker_profile")
                .first()
            )
            if endorser is None:
                raise serializers.ValidationError(
                    {"endorser_username": "نیروی کار فعالی با این نام کاربری یافت نشد."}
                )
            if current_user is not None and endorser.id == current_user.id:
                raise serializers.ValidationError(
                    {"endorser_username": "نمی‌توانید نام کاربری خودتان را وارد کنید."}
                )

            has_registered_skill = (
                WorkerProfile.objects.filter(user=endorser, skills=skill).exists()
                or WorkerSkillSetting.objects.filter(
                    worker_profile__user=endorser,
                    skill=skill,
                ).exists()
            )
            has_verified_credential = WorkerCredential.objects.filter(
                user=endorser,
                skill=skill,
                kind=WorkerCredential.Kind.CERTIFICATE,
                verification_status=WorkerCredential.VerificationStatus.VERIFIED,
            ).exists()
            if not (has_registered_skill and has_verified_credential):
                raise serializers.ValidationError(
                    {
                        "endorser_username": (
                            f"این کاربر باید مهارت «{skill.name}» و مدرک تاییدشده آن را "
                            "در پروفایل خود ثبت کرده باشد."
                        )
                    }
                )

            if current_user is not None and WorkerCredential.objects.filter(
                user=current_user,
                skill=skill,
                credential_type=WorkerCredential.CredentialType.PEER_ENDORSEMENT,
                endorser=endorser,
                verification_status__in=[
                    WorkerCredential.VerificationStatus.PENDING,
                    WorkerCredential.VerificationStatus.VERIFIED,
                ],
            ).exists():
                raise serializers.ValidationError(
                    {"endorser_username": "درخواست تایید این مهارت قبلاً برای این کاربر ارسال شده است."}
                )

            endorser_profile = getattr(endorser, "profile", None)
            endorser_display = (
                endorser_profile.full_name
                if endorser_profile and endorser_profile.full_name
                else endorser.username
            )
            attrs["kind"] = WorkerCredential.Kind.CERTIFICATE
            attrs["endorser"] = endorser
            attrs["tracking_code"] = ""
            attrs["verification_status"] = WorkerCredential.VerificationStatus.PENDING
            if not attrs.get("title"):
                attrs["title"] = f"تایید توسط {endorser_display}"
            return attrs

        # Legacy experience / certificate payload requires title
        if not (attrs.get("title") or "").strip():
            raise serializers.ValidationError({"title": "عنوان سابقه یا مدرک الزامی است."})
        return attrs


class IncomingEndorsementSerializer(serializers.ModelSerializer):
    requester_id = serializers.IntegerField(source="user.id", read_only=True)
    requester_name = serializers.SerializerMethodField()
    requester_username = serializers.CharField(source="user.username", read_only=True)
    requester_avatar = serializers.SerializerMethodField()
    skill_id = serializers.IntegerField(source="skill.id", read_only=True)
    skill_name = serializers.SerializerMethodField()
    verification_status_label = serializers.SerializerMethodField()

    class Meta:
        model = WorkerCredential
        fields = (
            "id",
            "requester_id",
            "requester_name",
            "requester_username",
            "requester_avatar",
            "skill_id",
            "skill_name",
            "verification_status",
            "verification_status_label",
            "created_at",
            "responded_at",
        )

    def get_requester_name(self, obj: WorkerCredential) -> str:
        profile = getattr(obj.user, "profile", None)
        return profile.full_name if profile and profile.full_name else obj.user.username

    def get_requester_avatar(self, obj: WorkerCredential) -> str | None:
        profile = getattr(obj.user, "profile", None)
        if not profile or not profile.avatar:
            return None
        return _abs_media_url(profile.avatar, self.context.get("request"))

    def get_skill_name(self, obj: WorkerCredential) -> str:
        return obj.skill.name if obj.skill_id and obj.skill else ""

    def get_verification_status_label(self, obj: WorkerCredential) -> str:
        return obj.get_verification_status_display()


class IncomingWorkCaseConfirmationSerializer(serializers.ModelSerializer):
    worker_id = serializers.IntegerField(source="user.id", read_only=True)
    worker_name = serializers.SerializerMethodField()
    worker_username = serializers.CharField(source="user.username", read_only=True)
    worker_avatar = serializers.SerializerMethodField()
    skill_name = serializers.SerializerMethodField()
    image = serializers.SerializerMethodField()
    video = serializers.SerializerMethodField()

    class Meta:
        model = PortfolioItem
        fields = (
            "id",
            "worker_id",
            "worker_name",
            "worker_username",
            "worker_avatar",
            "skill_name",
            "title",
            "description",
            "image",
            "video",
            "progress_percent",
            "is_pishkar_project",
            "employer_confirmation_status",
            "created_at",
            "employer_responded_at",
        )

    def get_worker_name(self, obj: PortfolioItem) -> str:
        profile = getattr(obj.user, "profile", None)
        return profile.full_name if profile and profile.full_name else obj.user.username

    def get_worker_avatar(self, obj: PortfolioItem) -> str | None:
        profile = getattr(obj.user, "profile", None)
        if not profile or not profile.avatar:
            return None
        return _abs_media_url(profile.avatar, self.context.get("request"))

    def get_skill_name(self, obj: PortfolioItem) -> str | None:
        return obj.skill.name if obj.skill_id and obj.skill else None

    def get_image(self, obj: PortfolioItem) -> str | None:
        return _abs_media_url(obj.image, self.context.get("request"))

    def get_video(self, obj: PortfolioItem) -> str | None:
        return _abs_media_url(obj.video, self.context.get("request"))


def _build_showcase_shared_data(user: User, request=None) -> dict:
    """Collect shared showcase profile, skills, portfolio, credentials, and stats."""
    from apps.jobs.models import JobInvite

    profile, _ = Profile.objects.get_or_create(user=user)
    worker_profile, _ = WorkerProfile.objects.get_or_create(user=user)
    skills = list(worker_profile.skills.select_related("parent").all())
    worker_completed = bool(skills and (worker_profile.work_modes or []))
    has_location = (
        worker_profile.latitude is not None and worker_profile.longitude is not None
    )

    portfolio_items = list(
        PortfolioItem.objects.filter(user=user).select_related("skill", "employer", "employer__profile")
    )
    credentials = list(
        WorkerCredential.objects.filter(user=user).select_related("skill", "endorser", "endorser__profile")
    )
    skill_settings = list(
        WorkerSkillSetting.objects.filter(worker_profile=worker_profile)
        .select_related("skill", "skill__parent")
        .order_by("id")
    )

    portfolio_count = sum(1 for item in portfolio_items if item.kind == PortfolioItem.Kind.PORTFOLIO)
    product_count = sum(1 for item in portfolio_items if item.kind == PortfolioItem.Kind.PRODUCT)
    total_views = sum(item.views_count for item in portfolio_items)
    completed_jobs_count = JobInvite.objects.filter(
        worker=user,
        status=JobInvite.Status.SELECTED,
    ).count()

    return {
        "profile": profile,
        "worker_profile": worker_profile,
        "has_location": has_location,
        "worker_completed": worker_completed,
        "skills": [
            {
                "id": s.id,
                "name": s.name,
                "parent": s.parent_id,
                "parent_name": s.parent.name if s.parent else None,
                "supports_remote": s.supports_remote,
                "supports_worker_location": s.supports_worker_location,
            }
            for s in skills
        ],
        "skill_ids": [s.id for s in skills],
        "skill_settings": WorkerSkillSettingSerializer(skill_settings, many=True).data,
        "portfolio_items": PortfolioItemSerializer(
            portfolio_items,
            many=True,
            context={"request": request},
        ).data,
        "credentials": WorkerCredentialSerializer(
            credentials,
            many=True,
            context={"request": request},
        ).data,
        "stats": {
            "completed_jobs_count": completed_jobs_count,
            "portfolio_count": portfolio_count,
            "product_count": product_count,
            "credentials_count": len(credentials),
            "total_views": total_views,
        },
    }


def _get_colleague_ids(user: User) -> set[int]:
    rows = ColleagueConnection.objects.filter(
        status=ColleagueConnection.Status.ACCEPTED
    ).filter(Q(requester=user) | Q(recipient=user)).values_list("requester_id", "recipient_id")
    ids: set[int] = set()
    for req_id, rec_id in rows:
        ids.add(rec_id if req_id == user.id else req_id)
    return ids


def _get_colleague_relation(viewer: User | None, target: User) -> tuple[str, int | None]:
    if viewer is None or not viewer.is_authenticated or viewer.id == target.id:
        return "none", None

    conns = list(
        ColleagueConnection.objects.filter(
            Q(requester=viewer, recipient=target) | Q(requester=target, recipient=viewer)
        ).order_by("-created_at", "-id")
    )
    accepted = next((c for c in conns if c.status == ColleagueConnection.Status.ACCEPTED), None)
    if accepted is not None:
        return "accepted", accepted.id
    pending = next((c for c in conns if c.status == ColleagueConnection.Status.PENDING), None)
    if pending is not None:
        if pending.requester_id == viewer.id:
            return "pending_outgoing", pending.id
        return "pending_incoming", pending.id
    return "none", None


def _get_colleague_status_map(viewer: User | None, target_ids) -> dict[int, str]:
    ids = {tid for tid in target_ids if tid}
    if viewer is None or not viewer.is_authenticated or not ids:
        return {}
    ids.discard(viewer.id)
    if not ids:
        return {}

    result: dict[int, str] = {}
    conns = ColleagueConnection.objects.filter(
        status__in=[
            ColleagueConnection.Status.PENDING,
            ColleagueConnection.Status.ACCEPTED,
        ]
    ).filter(
        Q(requester=viewer, recipient_id__in=ids)
        | Q(recipient=viewer, requester_id__in=ids)
    ).order_by("-created_at", "-id")
    for conn in conns:
        other_id = conn.recipient_id if conn.requester_id == viewer.id else conn.requester_id
        if conn.status == ColleagueConnection.Status.ACCEPTED:
            result[other_id] = "accepted"
        elif other_id not in result:
            result[other_id] = (
                "pending_outgoing"
                if conn.requester_id == viewer.id
                else "pending_incoming"
            )
    return result


class IncomingColleagueRequestSerializer(serializers.ModelSerializer):
    requester_id = serializers.IntegerField(source="requester.id", read_only=True)
    requester_name = serializers.SerializerMethodField()
    requester_username = serializers.CharField(source="requester.username", read_only=True)
    requester_avatar = serializers.SerializerMethodField()
    requester_headline = serializers.SerializerMethodField()
    requester_skills = serializers.SerializerMethodField()
    status_label = serializers.SerializerMethodField()

    class Meta:
        model = ColleagueConnection
        fields = (
            "id",
            "requester_id",
            "requester_name",
            "requester_username",
            "requester_avatar",
            "requester_headline",
            "requester_skills",
            "status",
            "status_label",
            "created_at",
            "responded_at",
        )

    def get_requester_name(self, obj: ColleagueConnection) -> str:
        profile = getattr(obj.requester, "profile", None)
        return profile.full_name if profile and profile.full_name else obj.requester.username

    def get_requester_avatar(self, obj: ColleagueConnection) -> str | None:
        profile = getattr(obj.requester, "profile", None)
        if not profile or not profile.avatar:
            return None
        return _abs_media_url(profile.avatar, self.context.get("request"))

    def get_requester_headline(self, obj: ColleagueConnection) -> str:
        profile = getattr(obj.requester, "profile", None)
        return profile.headline if profile else ""

    def get_requester_skills(self, obj: ColleagueConnection) -> list[dict]:
        wp = getattr(obj.requester, "worker_profile", None)
        if wp is None:
            return []
        return [{"id": s.id, "name": s.name} for s in wp.skills.all()[:4]]

    def get_status_label(self, obj: ColleagueConnection) -> str:
        return obj.get_status_display()


class ColleagueCollaborationOfferSerializer(serializers.ModelSerializer):
    sender_id = serializers.IntegerField(source="sender.id", read_only=True)
    sender_name = serializers.SerializerMethodField()
    sender_avatar = serializers.SerializerMethodField()
    recipient_id = serializers.IntegerField(source="recipient.id", read_only=True)
    recipient_name = serializers.SerializerMethodField()
    recipient_avatar = serializers.SerializerMethodField()
    offer_type_label = serializers.CharField(source="get_offer_type_display", read_only=True)
    status_label = serializers.CharField(source="get_status_display", read_only=True)
    job_request_id = serializers.IntegerField(read_only=True)
    direction = serializers.SerializerMethodField()

    class Meta:
        model = ColleagueCollaborationOffer
        fields = (
            "id",
            "offer_type",
            "offer_type_label",
            "title",
            "message",
            "status",
            "status_label",
            "job_request_id",
            "sender_id",
            "sender_name",
            "sender_avatar",
            "recipient_id",
            "recipient_name",
            "recipient_avatar",
            "direction",
            "created_at",
            "responded_at",
        )

    def _display_name(self, user: User) -> str:
        profile = getattr(user, "profile", None)
        return profile.full_name if profile and profile.full_name else user.username

    def _avatar_url(self, user: User) -> str | None:
        profile = getattr(user, "profile", None)
        if not profile or not profile.avatar:
            return None
        return _abs_media_url(profile.avatar, self.context.get("request"))

    def get_sender_name(self, obj: ColleagueCollaborationOffer) -> str:
        return self._display_name(obj.sender)

    def get_sender_avatar(self, obj: ColleagueCollaborationOffer) -> str | None:
        return self._avatar_url(obj.sender)

    def get_recipient_name(self, obj: ColleagueCollaborationOffer) -> str:
        return self._display_name(obj.recipient)

    def get_recipient_avatar(self, obj: ColleagueCollaborationOffer) -> str | None:
        return self._avatar_url(obj.recipient)

    def get_direction(self, obj: ColleagueCollaborationOffer) -> str:
        request = self.context.get("request")
        viewer = getattr(request, "user", None)
        if viewer is not None and viewer.is_authenticated and obj.recipient_id == viewer.id:
            return "incoming"
        return "outgoing"


def build_profile_payload(user: User, request=None) -> dict:
    """Build unified response dictionary for GET/PATCH /api/me/profile/ with both roles."""
    shared = _build_showcase_shared_data(user, request=request)
    profile: Profile = shared["profile"]
    worker_profile: WorkerProfile = shared["worker_profile"]
    location = None
    if shared["has_location"]:
        location = {
            "lat": float(worker_profile.latitude),
            "lng": float(worker_profile.longitude),
        }

    employer_profile, _ = EmployerProfile.objects.get_or_create(user=user)
    followers_count = UserFollow.objects.filter(following=user).count()
    following_count = UserFollow.objects.filter(follower=user).count()
    colleagues_count = len(_get_colleague_ids(user))

    return {
        "id": user.id,
        "role": user.role,
        "username": user.username,
        "is_phone_verified": user.is_phone_verified,
        "member_since": user.date_joined.isoformat() if user.date_joined else None,
        "full_name": profile.full_name,
        "person_type": profile.person_type,
        "national_code": profile.national_code,
        "legal_national_id": profile.legal_national_id,
        "city": profile.city,
        "headline": profile.headline,
        "avatar": _abs_media_url(profile.avatar, request),
        "cover_image": _abs_media_url(profile.cover_image, request),
        "bio": profile.bio,
        "is_completed": profile.is_completed,
        "worker_completed": shared["worker_completed"],
        "followers_count": followers_count,
        "following_count": following_count,
        "colleagues_count": colleagues_count,
        "worker_profile": {
            "skill_ids": shared["skill_ids"],
            "skills": shared["skills"],
            "skill_settings": shared["skill_settings"],
            "work_modes": worker_profile.work_modes or [],
            "location": location,
            "has_location": shared["has_location"],
            "is_completed": shared["worker_completed"],
        },
        "employer_profile": {
            "company_name": employer_profile.company_name,
        },
        "portfolio_items": shared["portfolio_items"],
        "credentials": shared["credentials"],
        "stats": shared["stats"],
    }


def build_public_worker_payload(worker: User, request=None) -> dict:
    """Build public/member-facing profile showcase payload without private contact/PII."""
    shared = _build_showcase_shared_data(worker, request=request)
    profile: Profile = shared["profile"]
    worker_profile: WorkerProfile = shared["worker_profile"]
    followers_count = UserFollow.objects.filter(following=worker).count()
    following_count = UserFollow.objects.filter(follower=worker).count()
    colleagues_count = len(_get_colleague_ids(worker))
    is_following = False
    if request is not None and request.user.is_authenticated and request.user.id != worker.id:
        is_following = UserFollow.objects.filter(
            follower=request.user,
            following=worker,
        ).exists()
    colleague_status, colleague_request_id = _get_colleague_relation(
        getattr(request, "user", None),
        worker,
    )

    return {
        "id": worker.id,
        "is_phone_verified": worker.is_phone_verified,
        "member_since": worker.date_joined.isoformat() if worker.date_joined else None,
        "full_name": profile.full_name or "کاربر پیشکار",
        "city": profile.city,
        "headline": profile.headline,
        "avatar": _abs_media_url(profile.avatar, request),
        "cover_image": _abs_media_url(profile.cover_image, request),
        "bio": profile.bio,
        "is_completed": profile.is_completed,
        "worker_completed": shared["worker_completed"],
        "followers_count": followers_count,
        "following_count": following_count,
        "colleagues_count": colleagues_count,
        "is_following": is_following,
        "colleague_status": colleague_status,
        "colleague_request_id": colleague_request_id,
        "worker_profile": {
            "skill_ids": shared["skill_ids"],
            "skills": shared["skills"],
            "skill_settings": shared["skill_settings"],
            "work_modes": worker_profile.work_modes or [],
            "has_location": shared["has_location"],
            "is_completed": shared["worker_completed"],
        },
        "portfolio_items": shared["portfolio_items"],
        "credentials": shared["credentials"],
        "stats": shared["stats"],
    }


def serialize_public_creator(
    creator: User,
    *,
    following_ids: set[int] | None = None,
    colleague_status_map: dict[int, str] | None = None,
    request=None,
) -> dict:
    """Compact safe summary of a creator/worker for feed stories, cards, and explorer."""
    profile = getattr(creator, "profile", None)
    worker_profile = getattr(creator, "worker_profile", None)
    skills = list(worker_profile.skills.all()) if worker_profile else []
    return {
        "id": creator.id,
        "full_name": (profile.full_name if profile and profile.full_name else "کاربر پیشکار"),
        "headline": (
            profile.headline
            if profile and profile.headline
            else (f"متخصص {skills[0].name}" if skills else "عضو پیشکار")
        ),
        "city": profile.city if profile else "",
        "avatar": _abs_media_url(profile.avatar, request) if profile else None,
        "is_verified": bool(creator.is_phone_verified and profile and profile.is_completed),
        "is_following": creator.id in (following_ids or set()),
        "colleague_status": (colleague_status_map or {}).get(creator.id, "none"),
        "skills": [{"id": s.id, "name": s.name} for s in skills[:4]],
    }


def serialize_feed_showcase_item(
    item: PortfolioItem,
    *,
    following_ids: set[int] | None = None,
    request=None,
) -> dict:
    """Serialize a portfolio work sample or store product together with safe creator metadata."""
    data = PortfolioItemSerializer(item, context={"request": request}).data
    data["author"] = serialize_public_creator(
        item.user,
        following_ids=following_ids,
        request=request,
    )
    return data
