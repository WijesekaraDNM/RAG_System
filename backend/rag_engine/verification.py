from .schemas import CoverLetterDocument, ResumeDocument


def _check_claim(label: str, text: str, ids: list[int], valid_ids: set[int], errors: list[str]) -> None:
    if not text.strip():
        return
    if not ids:
        errors.append(f"Missing evidence citation for {label}.")
        return
    unknown = sorted(set(ids) - valid_ids)
    if unknown:
        errors.append(f"Unknown evidence IDs {unknown} for {label}.")


def verify_resume(document: ResumeDocument, evidence_ids: set[int]) -> dict:
    """Check that generated resume claims reference retrieved chunk IDs.

    This checks citation integrity only; it does not prove that the cited text
    semantically supports the claim.
    """
    errors: list[str] = []
    cited_ids: set[int] = set()
    profile_attested_items = [
        f"{section.title}: {field.label + ': ' if field.label else ''}{field.value}"
        for section in document.custom_sections
        for field in section.fields
        if field.value.strip()
    ]

    _check_claim("summary", document.summary, document.summary_evidence_ids, evidence_ids, errors)
    cited_ids.update(document.summary_evidence_ids)

    for skill in document.skills:
        ids = document.skill_evidence_ids.get(skill, [])
        _check_claim(f"skill '{skill}'", skill, ids, evidence_ids, errors)
        cited_ids.update(ids)

    for index, experience in enumerate(document.experience):
        label = f"experience entry {index + 1} ({experience.role} at {experience.company})"
        _check_claim(label, f"{experience.role} {experience.company}", experience.evidence_ids, evidence_ids, errors)
        cited_ids.update(experience.evidence_ids)
        for bullet_index, bullet in enumerate(experience.bullets):
            bullet_label = f"experience {index + 1}, bullet {bullet_index + 1}"
            _check_claim(bullet_label, bullet.text, bullet.evidence_ids, evidence_ids, errors)
            cited_ids.update(bullet.evidence_ids)

    for index, achievement in enumerate(document.achievements):
        label = f"achievement {index + 1}"
        _check_claim(label, achievement.text, achievement.evidence_ids, evidence_ids, errors)
        cited_ids.update(achievement.evidence_ids)

    for index, project in enumerate(document.projects):
        label = f"project {index + 1} ({project.name})"
        _check_claim(label, f"{project.name} {project.description}", project.evidence_ids, evidence_ids, errors)
        cited_ids.update(project.evidence_ids)
        for bullet_index, bullet in enumerate(project.achievements):
            bullet_label = f"project {index + 1}, achievement {bullet_index + 1}"
            _check_claim(bullet_label, bullet.text, bullet.evidence_ids, evidence_ids, errors)
            cited_ids.update(bullet.evidence_ids)

    for index, education in enumerate(document.education):
        label = f"education {index + 1} ({education.qualification})"
        _check_claim(label, f"{education.qualification} {education.institution}", education.evidence_ids, evidence_ids, errors)
        cited_ids.update(education.evidence_ids)

    for index, certificate in enumerate(document.certificates):
        label = f"certificate {index + 1} ({certificate.name})"
        _check_claim(label, certificate.name, certificate.evidence_ids, evidence_ids, errors)
        cited_ids.update(certificate.evidence_ids)

    for index, publication in enumerate(document.publications):
        label = f"publication {index + 1} ({publication.title})"
        _check_claim(label, f"{publication.title} {publication.description}", publication.evidence_ids, evidence_ids, errors)
        cited_ids.update(publication.evidence_ids)

    return {
        "status": "needs_review" if errors else "citation_complete",
        "semantic_fact_check_performed": False,
        "errors": errors,
        "cited_evidence_ids": sorted(cited_ids),
        "profile_attested_items": profile_attested_items,
    }


def verify_cover_letter(document: CoverLetterDocument, evidence_ids: set[int]) -> dict:
    errors: list[str] = []
    cited_ids: set[int] = set()

    _check_claim("cover-letter opening", document.opening, document.opening_evidence_ids, evidence_ids, errors)
    cited_ids.update(document.opening_evidence_ids)

    for index, paragraph in enumerate(document.body):
        _check_claim(f"cover-letter paragraph {index + 1}", paragraph.text, paragraph.evidence_ids, evidence_ids, errors)
        cited_ids.update(paragraph.evidence_ids)

    _check_claim("cover-letter closing", document.closing, document.closing_evidence_ids, evidence_ids, errors)
    cited_ids.update(document.closing_evidence_ids)

    return {
        "status": "needs_review" if errors else "citation_complete",
        "semantic_fact_check_performed": False,
        "errors": errors,
        "cited_evidence_ids": sorted(cited_ids),
    }
