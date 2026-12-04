"""Bundle the constructor, example scenario and embedded images into index.html."""
import base64
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "src"


def read(name):
    return (SRC / name).read_text(encoding="utf-8")


def js_value(value):
    return json.dumps(value, ensure_ascii=False).replace("<", "\\u003c")


def build():
    images = {
        file.stem: "data:image/webp;base64," + base64.b64encode(file.read_bytes()).decode("ascii")
        for file in sorted((SRC / "assets").glob("*.webp"))
    }
    css = read("chat.css")
    scripts = "\n".join(read(name) for name in ("player.js", "editor.js", "site.js"))
    project = json.loads(read("podjezd31.json"))
    output = f"""<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Подъезд 31 · Конструктор чатов</title>
<style id="app-style">{css}</style>
</head>
<body>
<nav class="topbar" aria-label="Режим работы">
<span class="site-mark">✦  Истории в чате</span>
<div class="top-links">
<button type="button" class="selected" id="show-chat">Подъезд 31</button>
<button type="button" class="quiet" id="show-editor">Конструктор</button>
</div>
</nav>
<main id="app"></main>
<script>
{scripts}
website({js_value(project)},{js_value(images)},document.querySelector('#app-style').textContent);
</script>
</body>
</html>
"""
    (ROOT / "index.html").write_text(output, encoding="utf-8")


if __name__ == "__main__":
    build()
