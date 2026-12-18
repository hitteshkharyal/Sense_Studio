import io
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

from fastapi import HTTPException

from app import model_storage


class ModelStorageTests(unittest.TestCase):
    def test_local_model_artifact_round_trip(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            models_dir = Path(temp_dir) / "models"
            models_dir.mkdir()
            with (
                patch.object(model_storage, "STORAGE_BACKEND", "local"),
                patch.object(model_storage, "MODELS", models_dir),
            ):
                artifact = model_storage.save_model_artifact(
                    {"classes": ["cat", "dog"]}, "test.joblib"
                )

                self.assertEqual(
                    model_storage.load_model_artifact(artifact),
                    {"classes": ["cat", "dog"]},
                )

    def test_supabase_model_artifact_round_trip(self):
        serialized = io.BytesIO()
        model_storage.joblib.dump({"classes": ["cat", "dog"]}, serialized)
        with (
            patch.object(model_storage, "STORAGE_BACKEND", "supabase"),
            patch.object(model_storage, "MODEL_STORAGE_BUCKET", "private-models"),
            patch.object(model_storage, "_storage_request") as storage_request,
        ):
            artifact = model_storage.save_model_artifact(
                {"classes": ["cat", "dog"]}, "project_1.joblib"
            )
            self.assertEqual(artifact, "supabase://private-models/models/project_1.joblib")
            storage_request.assert_called_once()
            self.assertEqual(storage_request.call_args.args[:2], ("POST", "models/project_1.joblib"))

            storage_request.return_value = serialized.getvalue()
            loaded = model_storage.load_model_artifact(artifact)

        self.assertEqual(loaded, {"classes": ["cat", "dog"]})
        self.assertEqual(storage_request.call_args.args[:2], ("GET", "models/project_1.joblib"))

    def test_rejects_artifacts_from_an_unconfigured_bucket(self):
        with patch.object(model_storage, "MODEL_STORAGE_BUCKET", "private-models"):
            with self.assertRaises(HTTPException) as error:
                model_storage.read_model_artifact("supabase://other-bucket/models/model.joblib")

        self.assertEqual(error.exception.status_code, 410)

    def test_supabase_request_uses_secret_key_as_apikey_only(self):
        response = MagicMock()
        response.__enter__.return_value.read.return_value = b""
        with (
            patch.object(model_storage, "SUPABASE_URL", "https://example.supabase.co"),
            patch.object(model_storage, "SUPABASE_SECRET_KEY", "sb_secret_test"),
            patch.object(model_storage, "MODEL_STORAGE_BUCKET", "private-models"),
            patch.object(model_storage, "urlopen", return_value=response) as urlopen,
        ):
            model_storage._storage_request("POST", "models/model.joblib", b"model")

        request = urlopen.call_args.args[0]
        self.assertEqual(request.get_header("Apikey"), "sb_secret_test")
        self.assertIsNone(request.get_header("Authorization"))


if __name__ == "__main__":
    unittest.main()
