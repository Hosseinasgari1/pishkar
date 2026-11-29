from decimal import Decimal, InvalidOperation

from rest_framework import serializers

from apps.accounts.models import User
from apps.common.utils import normalize_iranian_national_code
from apps.profiles.models import (
    EmployerProfile,
    PortfolioItem,
    Profile,
    SkillCategory,
    WorkerProfile,
)


class SkillCategoryChildSerializer(serializers.ModelSerializer):
    class Meta:
        model = SkillCategory
        fields = ("id", "name", "parent")


class SkillCategoryTreeSerializer(serializers.ModelSerializer):
    children = SkillCategoryChildSerializer(many=True, read_only=True)

    class Meta:
        model = SkillCategory
        fields = ("id", "name", "parent", "children")


class MePatchSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ("first_name", "last_name", "email")


class RoleSelectSerializer(serializers.Serializer):
    role = serializers.ChoiceField(choices=User.Role.choices)


class ProfileUpdateSerializer(serializers.Serializer):
    full_name = serializers.CharField(max_length=150)
    national_code = serializers.CharField(required=False, allow_null=True, allow_blank=True)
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

        user = self.context.get("user")
        dup_qs = Profile.objects.filter(national_code=normalized)
        if user is not None:
            dup_qs = dup_qs.exclude(user=user)
        if dup_qs.exists():
            raise serializers.ValidationError("این کد ملی قبلاً در سامانه ثبت شده است.")
        return normalized

    def validate_city(self, value: str) -> str:
        return value.strip()

    def validate_location(self, value):
        if value is None or value == {}:
            return None
        if "lat" not in value or "lng" not in value:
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

    def validate(self, attrs):
        update_worker: bool = bool(self.context.get("update_worker", False))
        profile: Profile | None = self.context.get("profile")

        if profile is not None and not profile.is_completed and not attrs.get("national_code"):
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


class PortfolioItemSerializer(serializers.ModelSerializer):
    image = serializers.SerializerMethodField()

    class Meta:
        model = PortfolioItem
        fields = ("id", "kind", "title", "image", "price", "views_count", "created_at")

    def get_image(self, obj: PortfolioItem) -> str | None:
        if not obj.image:
            return None
        request = self.context.get("request")
        return request.build_absolute_uri(obj.image.url) if request else obj.image.url


class PortfolioItemCreateSerializer(serializers.ModelSerializer):
    class Meta:
        model = PortfolioItem
        fields = ("kind", "title", "image", "price")

    def validate_title(self, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise serializers.ValidationError("عنوان الزامی است.")
        return cleaned


def build_profile_payload(user: User, request=None) -> dict:
    """Build unified response dictionary for GET/PATCH /api/me/profile/ with both roles."""
    profile, _ = Profile.objects.get_or_create(user=user)
    avatar_url = None
    if profile.avatar:
        avatar_url = (
            request.build_absolute_uri(profile.avatar.url) if request else profile.avatar.url
        )
    cover_url = None
    if profile.cover_image:
        cover_url = (
            request.build_absolute_uri(profile.cover_image.url)
            if request
            else profile.cover_image.url
        )

    worker_profile, _ = WorkerProfile.objects.get_or_create(user=user)
    skills = list(worker_profile.skills.select_related("parent").all())
    location = None
    if worker_profile.latitude is not None and worker_profile.longitude is not None:
        location = {
            "lat": float(worker_profile.latitude),
            "lng": float(worker_profile.longitude),
        }
    worker_completed = bool(skills and (worker_profile.work_modes or []))

    employer_profile, _ = EmployerProfile.objects.get_or_create(user=user)
    portfolio_qs = PortfolioItem.objects.filter(user=user)

    return {
        "role": user.role,
        "username": user.username,
        "is_phone_verified": user.is_phone_verified,
        "full_name": profile.full_name,
        "national_code": profile.national_code,
        "city": profile.city,
        "headline": profile.headline,
        "avatar": avatar_url,
        "cover_image": cover_url,
        "bio": profile.bio,
        "is_completed": profile.is_completed,
        "worker_completed": worker_completed,
        "worker_profile": {
            "skill_ids": [s.id for s in skills],
            "skills": [
                {"id": s.id, "name": s.name, "parent": s.parent_id}
                for s in skills
            ],
            "work_modes": worker_profile.work_modes or [],
            "location": location,
            "is_completed": worker_completed,
        },
        "employer_profile": {
            "company_name": employer_profile.company_name,
        },
        "portfolio_items": PortfolioItemSerializer(
            portfolio_qs,
            many=True,
            context={"request": request},
        ).data,
    }
