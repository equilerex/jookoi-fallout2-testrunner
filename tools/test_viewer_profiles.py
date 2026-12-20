"""Profile selection checks without a game, display or personal configuration."""
import json
from pathlib import Path
import runpy
import tempfile
import tkinter as tk
import unittest
from unittest.mock import Mock

viewer = runpy.run_path(str(Path(__file__).with_name("f2-viewer.py")))
F2Viewer = viewer["F2Viewer"]


class ProfilePickerTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.ui = ui = F2Viewer.__new__(F2Viewer)
        self.tcl = tk.Tcl()
        ui.workspace = tk.StringVar(self.tcl, value=str(self.root))
        ui.test_choice = tk.StringVar(self.tcl)
        ui.launch_choice = tk.StringVar(self.tcl)
        ui.test_box = Mock()
        ui.run_button = Mock()
        ui._open_workspace_doc = Mock()
        ui._found_sessions = []
        ui.launch_choice.trace_add("write", lambda *_: ui._load_tests())
        self.write("f2.local.json", {"profiles": {"mod": {"campaignMap": "specs/campaign/map.md", "gameDir": "mod"}}})
        self.write("specs/campaign/map.md", {})
        self.write("specs/campaign/vanilla/main-quest-map.md", {})
        self.write("specs/campaign/quest.json", {"profile": "mod", "picker": {"include": True},
                                                "start": {}, "steps": [{"do": "wait"}]})
        self.write("specs/hidden.json", {"profile": "mod", "start": {}, "steps": [{"do": "wait"}]})

    def write(self, name, data):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(data), encoding="utf-8")

    def test_switch_game_filters_runnable_specs(self):
        ui = self.ui
        ui.launch_choice.set("mod")
        self.assertEqual(list(ui.tests.values()), [("mod", "specs/campaign/quest.json")])
        ui.launch_choice.set("vanilla")
        self.assertTrue(ui.tests)
        self.assertEqual({game for game, _ in ui.tests.values()}, {"vanilla"})
        self.assertIn(ui.test_choice.get(), ui.tests)

    def test_generated_opening_is_selectable_once(self):
        self.ui.workspace.set(str(Path(__file__).resolve().parents[1]))
        self.ui.launch_choice.set('vanilla')
        paths = [path for _, path in self.ui.tests.values()]
        self.assertEqual(paths.count('specs/campaign/vanilla/arroyo-opening.json'), 1)
        self.assertFalse(any(path.endswith(('.md', '.route.json')) for path in paths))

    def test_missing_content_never_falls_back_to_vanilla(self):
        ui = self.ui
        ui.launch_choice.set("empty")
        self.assertFalse(ui.tests)
        ui.run_button.configure.assert_called_with(state="disabled")
        ui.run_test()
        ui._open_workspace_doc.assert_not_called()

    def test_last_run_without_profile_matches_game_folder(self):
        self.write("_runs/games/id/f2-sessions/now/session.jsonl", {"run": {"gameDir": str(self.root / "mod")}})
        self.ui.launch_choice.set(viewer["LAUNCH_LAST"])
        self.assertEqual(self.ui._selected_profile(), "mod")
        self.assertEqual(len(self.ui.tests), 1)


if __name__ == "__main__":
    unittest.main()
