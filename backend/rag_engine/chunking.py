import re


SECTION_NAMES = {
    "experience": ("experience", "employment", "work experience"),
    "education": ("education", "academic", "qualification"),
    "projects": ("projects", "portfolio"),
    "skills": ("skills", "technical skills", "competencies"),
    "certificates": ("certificates", "certifications"),
}


def detect_section(text: str) -> str:
    lowered = text.lower()

    for section, headings in SECTION_NAMES.items():
        if any(re.search(rf"\b{re.escape(h)}\b", lowered) for h in headings):
            return section

    return "profile"


def chunk(text: str, max_chars: int = 1200) -> list[str]:
    text = text.replace("\x00", "")
    blocks = re.split(r"\n\s*\n", text)

    chunks = []
    current = ""

    for block in blocks:
        block = block.strip()
        if not block:
            continue

        if len(block) > max_chars:
            lines = block.split("\n")
            for line in lines:
                if current and len(current) + len(line) > max_chars:
                    chunks.append(current)
                    current = ""
                current = f"{current}\n{line}".strip()
            continue

        if current and len(current) + len(block) > max_chars:
            chunks.append(current)
            current = ""

        current = f"{current}\n{block}".strip()

    if current:
        chunks.append(current)

    return chunks