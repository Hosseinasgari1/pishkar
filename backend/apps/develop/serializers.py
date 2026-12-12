from rest_framework import serializers

from apps.develop.models import DevelopDeployment, DevelopMessage, DevelopWorkspace


class DevelopWorkspaceSerializer(serializers.ModelSerializer):
    class Meta:
        model = DevelopWorkspace
        fields = (
            "slug",
            "agy_conversation_id",
            "selected_model",
            "status",
            "preview_healthy",
            "last_preview_build_at",
            "last_error",
            "updated_at",
        )


class DevelopMessageSerializer(serializers.ModelSerializer):
    author_username = serializers.CharField(source="author.username", read_only=True, default=None)

    class Meta:
        model = DevelopMessage
        fields = (
            "id",
            "role",
            "author_username",
            "content",
            "status",
            "preview_url",
            "changed_files",
            "steps",
            "duration_seconds",
            "created_at",
            "updated_at",
        )


class DevelopDeploymentSerializer(serializers.ModelSerializer):
    triggered_by_username = serializers.CharField(
        source="triggered_by.username",
        read_only=True,
        default=None,
    )

    class Meta:
        model = DevelopDeployment
        fields = (
            "id",
            "action",
            "status",
            "previous_commit",
            "target_commit",
            "summary",
            "log",
            "triggered_by_username",
            "created_at",
            "finished_at",
        )


class PromptRequestSerializer(serializers.Serializer):
    prompt = serializers.CharField(min_length=1, max_length=12000, trim_whitespace=True)
    new_session = serializers.BooleanField(required=False, default=False)
    model = serializers.CharField(required=False, allow_blank=True, max_length=128, default="")


class RollbackRequestSerializer(serializers.Serializer):
    deployment_id = serializers.IntegerField(required=False)
    commit = serializers.CharField(required=False, allow_blank=False, max_length=64)

    def validate(self, attrs):
        if not attrs.get("deployment_id") and not attrs.get("commit"):
            raise serializers.ValidationError("شناسه انتشار یا شناسه commit باید مشخص شود.")
        return attrs
