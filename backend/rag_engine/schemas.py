from pydantic import BaseModel, Field, field_validator, model_validator


class PersonalDetails(BaseModel):
    name: str | None = None
    email: str | None = None
    phone: str | None = None
    location: str | None = None
    linkedin: str | None = None
    portfolio: str | None = None


class ExperienceItem(BaseModel):
    role: str = ""
    company: str = ""
    location: str | None = None
    start_date: str | None = None
    end_date: str | None = None
    achievements: list[str] = Field(default_factory=list)
    evidence_ids: list[int] = Field(default_factory=list)


class EducationItem(BaseModel):
    qualification: str = ""
    institution: str = ""
    start_date: str | None = None
    end_date: str | None = None
    evidence_ids: list[int] = Field(default_factory=list)


class SkillCategory(BaseModel):
    category: str = "Technical Skills"
    skills: list[str] = Field(default_factory=list)


class ProjectItem(BaseModel):
    name: str = ""
    description: str = ""
    technologies: list[str] = Field(default_factory=list)
    achievements: list[str] = Field(default_factory=list)
    evidence_ids: list[int] = Field(default_factory=list)

    @field_validator("description", mode="before")
    @classmethod
    def normalize_description(cls, value):
        # Gemini sometimes emits a list of description sentences instead of a string.
        if isinstance(value, list):
            return " ".join(str(part).strip() for part in value if part is not None).strip()
        if value is None:
            return ""
        return value


class CertificateItem(BaseModel):
    name: str = ""
    issuer: str | None = None
    date: str | None = None
    evidence_ids: list[int] = Field(default_factory=list)


class PublicationItem(BaseModel):
    title: str = ""
    description: str = ""
    venue: str | None = None
    date: str | None = None
    link: str | None = None
    evidence_ids: list[int] = Field(default_factory=list)


class CustomSectionField(BaseModel):
    label: str = Field(default="", max_length=80)
    value: str = Field(default="", max_length=2000)


def _normalize_custom_section_fields(value):
    if not isinstance(value, list):
        return []
    return [
        {"label": "Item", "value": item} if isinstance(item, str) else item
        for item in value
    ]


class CustomResumeSection(BaseModel):
    title: str = Field(default="", max_length=80)
    fields: list[CustomSectionField] = Field(default_factory=list, max_length=30)

    @model_validator(mode="before")
    @classmethod
    def normalize_legacy_entries(cls, value):
        if isinstance(value, dict):
            fields = value.get("fields", value.get("entries", []))
            value = {**value, "fields": _normalize_custom_section_fields(fields)}
        return value


class ProfessionalReference(BaseModel):
    name: str = ""
    title: str = ""
    organization: str = ""
    relationship: str = ""
    email: str = ""
    phone: str = ""
    is_non_relative: bool = False
    permission_confirmed: bool = False

    @field_validator("name", "title", "organization", "relationship", "email", "phone", mode="before")
    @classmethod
    def normalize_optional_text(cls, value):
        # Model extraction may use null for unknown optional reference details.
        return "" if value is None else value


class MasterProfile(BaseModel):
    personal: PersonalDetails = Field(default_factory=PersonalDetails)
    summary: str = ""
    skills: list[str] = Field(default_factory=list)
    skill_categories: list[SkillCategory] = Field(default_factory=list)
    experience: list[ExperienceItem] = Field(default_factory=list)
    achievements: list[str] = Field(default_factory=list)
    education: list[EducationItem] = Field(default_factory=list)
    projects: list[ProjectItem] = Field(default_factory=list)
    custom_sections: list[CustomResumeSection] = Field(default_factory=list, max_length=10)
    certificates: list[CertificateItem] = Field(default_factory=list)
    publications: list[PublicationItem] = Field(default_factory=list)
    languages: list[str] = Field(default_factory=list)
    references: list[ProfessionalReference] = Field(default_factory=list)

    @field_validator("certificates", mode="before")
    @classmethod
    def normalize_certificates(cls, value):
        # Accept older profile JSON where certificates were stored as plain strings.
        if isinstance(value, list):
            return [
                {"name": item} if isinstance(item, str) else item
                for item in value
            ]
        return value


class JobRequirements(BaseModel):
    title: str = ""
    company: str = ""
    location: str | None = None
    work_mode: str | None = None
    required_skills: list[str] = Field(default_factory=list)
    preferred_skills: list[str] = Field(default_factory=list)
    responsibilities: list[str] = Field(default_factory=list)
    education: list[str] = Field(default_factory=list)
    experience: str | None = None
    keywords: list[str] = Field(default_factory=list)

    @field_validator("title", "company", mode="before")
    @classmethod
    def normalize_required_text(cls, value):
        # The analyzer may return null when the posting omits a title or company.
        return "" if value is None else value

    @field_validator(
        "required_skills",
        "preferred_skills",
        "responsibilities",
        "education",
        "keywords",
        mode="before",
    )
    @classmethod
    def normalize_optional_lists(cls, value):
        # Gemini may return null when a posting omits an optional category.
        if value is None:
            return []
        # Be tolerant if the model emits one item as a string instead of an array.
        if isinstance(value, str):
            value = value.strip()
            return [value] if value else []
        return value


class ResumeBullet(BaseModel):
    text: str
    evidence_ids: list[int] = Field(default_factory=list)


def _normalize_resume_bullets(value):
    if value is None:
        return []
    if isinstance(value, str):
        value = [value]
    if isinstance(value, list):
        return [
            {"text": item, "evidence_ids": []} if isinstance(item, str) else item
            for item in value
        ]
    return value


class ResumeExperience(BaseModel):
    role: str
    company: str
    location: str | None = None
    start_date: str | None = None
    end_date: str | None = None
    evidence_ids: list[int] = Field(default_factory=list)
    bullets: list[ResumeBullet] = Field(default_factory=list)

    @field_validator("bullets", mode="before")
    @classmethod
    def normalize_bullets(cls, value):
        return _normalize_resume_bullets(value)


class ResumeProject(BaseModel):
    name: str
    description: str
    technologies: list[str] = Field(default_factory=list)
    achievements: list["ResumeBullet"] = Field(default_factory=list)
    evidence_ids: list[int] = Field(default_factory=list)

    @field_validator("achievements", mode="before")
    @classmethod
    def normalize_achievements(cls, value):
        return _normalize_resume_bullets(value)


class ResumeEducation(BaseModel):
    qualification: str
    institution: str
    start_date: str | None = None
    end_date: str | None = None
    evidence_ids: list[int] = Field(default_factory=list)


class ResumeCertificate(BaseModel):
    name: str
    evidence_ids: list[int] = Field(default_factory=list)


class ResumePublication(BaseModel):
    title: str
    description: str = ""
    venue: str | None = None
    date: str | None = None
    link: str | None = None
    evidence_ids: list[int] = Field(default_factory=list)


class ResumeCustomSection(BaseModel):
    title: str = Field(default="", max_length=80)
    fields: list[CustomSectionField] = Field(default_factory=list, max_length=30)

    @model_validator(mode="before")
    @classmethod
    def normalize_legacy_entries(cls, value):
        if isinstance(value, dict):
            fields = value.get("fields", value.get("entries", []))
            value = {**value, "fields": _normalize_custom_section_fields(fields)}
        return value


class ResumeSkillCategory(BaseModel):
    category: str
    skills: list[str] = Field(default_factory=list)


class ResumeDocument(BaseModel):
    personal: PersonalDetails = Field(default_factory=PersonalDetails)
    summary: str = ""
    summary_evidence_ids: list[int] = Field(default_factory=list)
    skills: list[str] = Field(default_factory=list)
    skill_categories: list[ResumeSkillCategory] = Field(default_factory=list)
    skill_evidence_ids: dict[str, list[int]] = Field(default_factory=dict)
    experience: list[ResumeExperience] = Field(default_factory=list)
    achievements: list[ResumeBullet] = Field(default_factory=list)
    projects: list[ResumeProject] = Field(default_factory=list)
    custom_sections: list[ResumeCustomSection] = Field(default_factory=list, max_length=10)
    education: list[ResumeEducation] = Field(default_factory=list)
    certificates: list[ResumeCertificate] = Field(default_factory=list)
    publications: list[ResumePublication] = Field(default_factory=list)
    references: list[ProfessionalReference] = Field(default_factory=list)

    @field_validator("achievements", mode="before")
    @classmethod
    def normalize_achievements(cls, value):
        return _normalize_resume_bullets(value)

    @model_validator(mode="before")
    @classmethod
    def normalize_skill_evidence(cls, value):
        if not isinstance(value, dict):
            return value

        evidence = value.get("skill_evidence_ids")
        if isinstance(evidence, list):
            skills = value.get("skills") or []
            ids = [item for item in evidence if isinstance(item, int)]
            value = dict(value)
            value["skill_evidence_ids"] = {
                skill: ids.copy() for skill in skills if isinstance(skill, str)
            }
            if not skills and ids:
                value["skill_evidence_ids"] = {"_unassigned": ids}
        elif evidence is None:
            value = dict(value)
            value["skill_evidence_ids"] = {}

        return value


class CoverLetterParagraph(BaseModel):
    text: str
    evidence_ids: list[int] = Field(default_factory=list)


class CoverLetterDocument(BaseModel):
    personal: PersonalDetails = Field(default_factory=PersonalDetails)
    opening: str
    opening_evidence_ids: list[int] = Field(default_factory=list)
    body: list[CoverLetterParagraph] = Field(default_factory=list)
    closing: str
    closing_evidence_ids: list[int] = Field(default_factory=list)
