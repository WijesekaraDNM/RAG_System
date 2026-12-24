"""Local DOCX rendering for generated JobPilot documents."""
from io import BytesIO
from typing import Literal
from xml.sax.saxutils import escape

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.shared import Inches, Pt, RGBColor
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_LEFT, TA_RIGHT
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import HRFlowable, KeepTogether, ListFlowable, ListItem, Paragraph, SimpleDocTemplate, Spacer

from .formatting import DEFAULT_FORMAT_PROFILE, normalize_format_profile
from .schemas import CoverLetterDocument, ResumeDocument

TemplateName = Literal["match", "classic", "modern"]
NAVY = RGBColor(27, 49, 79)
BLUE = RGBColor(46, 99, 174)
MUTED = RGBColor(91, 103, 120)


def resolve_format_profile(template: TemplateName, profile: dict | None = None) -> dict:
    """Use the latest CV profile by default, with stable built-in overrides."""
    if template == "match" and profile:
        return normalize_format_profile(profile)
    result = dict(DEFAULT_FORMAT_PROFILE)
    if template == "modern":
        result.update({"accent_color": "#2e63ae", "name_color": "#1b314f", "font_family": "Arial"})
    return normalize_format_profile(result)


def _rgb(value: str) -> RGBColor:
    return RGBColor.from_string(value.lstrip("#").upper())


def _set_base_style(document: Document, profile: dict) -> None:
    section = document.sections[0]
    section.page_width = Pt(profile["page_width_pt"])
    section.page_height = Pt(profile["page_height_pt"])
    section.top_margin = Pt(profile["margin_top_pt"])
    section.bottom_margin = Pt(profile["margin_bottom_pt"])
    section.left_margin = Pt(profile["margin_left_pt"])
    section.right_margin = Pt(profile["margin_right_pt"])
    normal = document.styles["Normal"]
    normal.font.name = profile["font_family"]
    normal.font.size = Pt(9.5)
    normal.font.color.rgb = _rgb(profile["text_color"])
    normal.paragraph_format.space_after = Pt(3)
    normal.paragraph_format.line_spacing = 1.05


def _add_section_title(document: Document, title: str, template: TemplateName, profile: dict) -> None:
    paragraph = document.add_paragraph()
    paragraph.paragraph_format.space_before = Pt(9)
    paragraph.paragraph_format.space_after = Pt(3)
    run = paragraph.add_run(title.upper())
    run.bold = True
    run.font.size = Pt(10)
    run.font.color.rgb = _rgb(profile["accent_color"])
    if template == "classic":
        paragraph.paragraph_format.keep_with_next = True


def _add_bullet(document: Document, text: str) -> None:
    paragraph = document.add_paragraph(style="List Bullet")
    paragraph.paragraph_format.left_indent = Inches(0.2)
    paragraph.paragraph_format.first_line_indent = Inches(-0.12)
    paragraph.paragraph_format.space_after = Pt(2)
    paragraph.add_run(text)


def _contact_lines(personal) -> list[str]:
    return [
        value.strip()
        for value in (
            personal.email,
            personal.phone,
            personal.location,
            personal.linkedin,
            personal.portfolio,
        )
        if value and value.strip()
    ]


def render_resume_docx(
    resume: ResumeDocument,
    template: TemplateName = "match",
    format_profile: dict | None = None,
) -> BytesIO:
    document = Document()
    profile = resolve_format_profile(template, format_profile)
    _set_base_style(document, profile)

    name = resume.personal.name or "Candidate Name"
    heading = document.add_paragraph()
    heading.alignment = {
        "left": WD_ALIGN_PARAGRAPH.LEFT,
        "center": WD_ALIGN_PARAGRAPH.CENTER,
        "right": WD_ALIGN_PARAGRAPH.RIGHT,
    }[profile["header_alignment"]]
    heading.paragraph_format.space_after = Pt(2)
    name_run = heading.add_run(name)
    name_run.bold = True
    name_run.font.name = profile["font_family"]
    name_run.font.size = Pt(20 if template == "modern" else 18)
    name_run.font.color.rgb = _rgb(profile["name_color"])

    contact = " | ".join(_contact_lines(resume.personal))
    if contact:
        contact_paragraph = document.add_paragraph()
        contact_paragraph.alignment = heading.alignment
        contact_paragraph.paragraph_format.space_after = Pt(5)
        contact_run = contact_paragraph.add_run(contact)
        contact_run.font.size = Pt(8.5)
        contact_run.font.color.rgb = MUTED

    if resume.summary.strip():
        _add_section_title(document, "Professional Summary", template, profile)
        document.add_paragraph(resume.summary.strip())

    if resume.skill_categories:
        _add_section_title(document, "Skills", template, profile)
        for category in resume.skill_categories:
            if not category.skills:
                continue
            paragraph = document.add_paragraph()
            paragraph.paragraph_format.space_after = Pt(2)
            paragraph.add_run(f"{category.category}: ").bold = True
            paragraph.add_run(" · ".join(skill for skill in category.skills if skill.strip()))
    elif resume.skills:
        _add_section_title(document, "Skills", template, profile)
        document.add_paragraph(" · ".join(skill for skill in resume.skills if skill.strip()))

    if resume.experience:
        _add_section_title(document, "Experience", template, profile)
        for item in resume.experience:
            title = document.add_paragraph()
            title.paragraph_format.space_before = Pt(4)
            title.paragraph_format.space_after = Pt(1)
            title.paragraph_format.keep_with_next = bool(item.bullets)
            role = title.add_run(item.role or "Role")
            role.bold = True
            company_detail = " · ".join(part for part in (item.company, item.location) if part)
            dates = " – ".join(part for part in (item.start_date, item.end_date) if part)
            suffix = " | ".join(part for part in (company_detail, dates) if part)
            if suffix:
                detail = title.add_run(f"  {suffix}")
                detail.font.color.rgb = MUTED
            for bullet in item.bullets:
                if bullet.text.strip():
                    _add_bullet(document, bullet.text.strip())

    if resume.projects:
        _add_section_title(document, "Projects", template, profile)
        for project in resume.projects:
            title = document.add_paragraph()
            title.paragraph_format.space_after = Pt(1)
            title.add_run(project.name or "Project").bold = True
            if project.technologies:
                technologies = title.add_run(f"  |  {', '.join(project.technologies)}")
                technologies.italic = True
                technologies.font.color.rgb = MUTED
            if project.description.strip():
                document.add_paragraph(project.description.strip())

    if resume.achievements:
        _add_section_title(document, "Achievements", template, profile)
        for achievement in resume.achievements:
            if achievement.text.strip():
                _add_bullet(document, achievement.text.strip())

    if resume.education:
        _add_section_title(document, "Education", template, profile)
        for item in resume.education:
            paragraph = document.add_paragraph()
            paragraph.paragraph_format.space_after = Pt(2)
            paragraph.add_run(item.qualification or "Qualification").bold = True
            details = " · ".join(part for part in (item.institution, " – ".join(p for p in (item.start_date, item.end_date) if p)) if part)
            if details:
                paragraph.add_run(f"  |  {details}")

    certificates = [item.name for item in resume.certificates if item.name.strip()]
    if certificates:
        _add_section_title(document, "Certifications", template, profile)
        for certificate in certificates:
            _add_bullet(document, certificate)

    if resume.publications:
        _add_section_title(document, "Publications", template, profile)
        for publication in resume.publications:
            if not publication.title.strip():
                continue
            details = " · ".join(value for value in (publication.venue, publication.date, publication.link) if value)
            paragraph = document.add_paragraph(style="List Bullet")
            paragraph.paragraph_format.left_indent = Inches(0.2)
            paragraph.paragraph_format.first_line_indent = Inches(-0.12)
            paragraph.paragraph_format.space_after = Pt(2)
            paragraph.add_run(publication.title).bold = True
            if details:
                paragraph.add_run(f" — {details}")
            if publication.description.strip():
                paragraph.add_run(f". {publication.description.strip()}")

    for custom_section in resume.custom_sections:
        fields = [field for field in custom_section.fields if field.value.strip()]
        if not custom_section.title.strip() or not fields:
            continue
        _add_section_title(document, custom_section.title.strip(), template, profile)
        for field in fields:
            text = f"{field.label.strip()}: {field.value.strip()}" if field.label.strip() else field.value.strip()
            _add_bullet(document, text)

    if resume.references:
        _add_section_title(document, "Professional References", template, profile)
        for reference in resume.references[:2]:
            paragraph = document.add_paragraph()
            paragraph.paragraph_format.space_after = Pt(4)
            paragraph.add_run(reference.name).bold = True
            details = " · ".join(
                value.strip()
                for value in (
                    reference.title,
                    reference.organization,
                    f"Professional relationship: {reference.relationship}" if reference.relationship else "",
                    reference.email,
                    reference.phone,
                )
                if value and value.strip()
            )
            if details:
                paragraph.add_run(f"\n{details}")

    output = BytesIO()
    document.save(output)
    output.seek(0)
    return output


def render_cover_letter_docx(
    letter: CoverLetterDocument,
    template: TemplateName = "match",
    format_profile: dict | None = None,
) -> BytesIO:
    document = Document()
    profile = resolve_format_profile(template, format_profile)
    _set_base_style(document, profile)

    personal = letter.personal
    name = personal.name or "Candidate Name"
    heading = document.add_paragraph()
    heading.alignment = {
        "left": WD_ALIGN_PARAGRAPH.LEFT,
        "center": WD_ALIGN_PARAGRAPH.CENTER,
        "right": WD_ALIGN_PARAGRAPH.RIGHT,
    }[profile["header_alignment"]]
    heading.paragraph_format.space_after = Pt(2)
    name_run = heading.add_run(name)
    name_run.bold = True
    name_run.font.size = Pt(18 if template == "modern" else 16)
    name_run.font.name = profile["font_family"]
    name_run.font.color.rgb = _rgb(profile["name_color"])

    for line in _contact_lines(personal):
        contact_line = document.add_paragraph(line)
        contact_line.alignment = heading.alignment
        contact_line.paragraph_format.space_after = Pt(0)
        for run in contact_line.runs:
            run.font.size = Pt(8.5)
            run.font.color.rgb = _rgb(profile["text_color"])

    document.add_paragraph()
    if letter.opening.strip():
        document.add_paragraph(letter.opening.strip())
    for paragraph in letter.body:
        if paragraph.text.strip():
            document.add_paragraph(paragraph.text.strip())
    if letter.closing.strip():
        document.add_paragraph(letter.closing.strip())

    output = BytesIO()
    document.save(output)
    output.seek(0)
    return output


def _pdf_color(value: str):
    return colors.HexColor(value)


def _pdf_font(family: str) -> str:
    if family in {"Georgia", "Cambria", "Times New Roman"}:
        return "Times-Roman"
    return "Helvetica"


def _pdf_bold_font(family: str) -> str:
    return "Times-Bold" if family == "Times-Roman" else "Helvetica-Bold"


def _pdf_paragraph(text: str, style: ParagraphStyle) -> Paragraph:
    return Paragraph(escape(text).replace("\n", "<br/>"), style)


def _pdf_document(profile: dict, output: BytesIO, template: TemplateName):
    resolved = resolve_format_profile(template, profile)
    page_size = (resolved["page_width_pt"], resolved["page_height_pt"])
    return SimpleDocTemplate(
        output,
        pagesize=page_size,
        leftMargin=resolved["margin_left_pt"],
        rightMargin=resolved["margin_right_pt"],
        topMargin=resolved["margin_top_pt"],
        bottomMargin=resolved["margin_bottom_pt"],
        title="JobPilot application document",
    ), resolved


def _pdf_styles(profile: dict, template: TemplateName):
    family = _pdf_font(profile["font_family"])
    alignment = {"left": TA_LEFT, "center": TA_CENTER, "right": TA_RIGHT}[profile["header_alignment"]]
    accent = _pdf_color(profile["accent_color"])
    text = _pdf_color(profile["text_color"])
    name = _pdf_color(profile["name_color"])
    size = 10 if template == "modern" else 9.5
    return {
        "name": ParagraphStyle("ResumeName", fontName=_pdf_bold_font(family), fontSize=20 if template == "modern" else 18, leading=24, textColor=name, alignment=alignment, spaceAfter=3),
        "contact": ParagraphStyle("ResumeContact", fontName=family, fontSize=8, leading=11, textColor=text, alignment=alignment, spaceAfter=9),
        "heading": ParagraphStyle("ResumeHeading", fontName=_pdf_bold_font(family), fontSize=size, leading=13, textColor=accent, spaceBefore=8, spaceAfter=3, keepWithNext=True),
        "body": ParagraphStyle("ResumeBody", fontName=family, fontSize=9, leading=12, textColor=text, spaceAfter=4),
        "entry": ParagraphStyle("ResumeEntry", fontName=family, fontSize=9, leading=12, textColor=text, spaceAfter=2),
        "meta": ParagraphStyle("ResumeMeta", fontName=family, fontSize=8, leading=10, textColor=_pdf_color("#68738a"), spaceAfter=2),
    }


def _pdf_section(story: list, title: str, styles: dict) -> None:
    story.append(Paragraph(escape(title.upper()), styles["heading"]))
    story.append(HRFlowable(width="100%", thickness=0.5, color=styles["heading"].textColor, spaceAfter=4))


def render_resume_pdf(
    resume: ResumeDocument,
    template: TemplateName = "match",
    format_profile: dict | None = None,
) -> BytesIO:
    profile = resolve_format_profile(template, format_profile)
    output = BytesIO()
    document, profile = _pdf_document(profile, output, template)
    styles = _pdf_styles(profile, template)
    story: list = [Paragraph(escape(resume.personal.name or "Candidate Name"), styles["name"])]
    contact = " · ".join(_contact_lines(resume.personal))
    if contact:
        story.append(_pdf_paragraph(contact, styles["contact"]))

    if resume.summary.strip():
        _pdf_section(story, "Professional Summary", styles)
        story.append(_pdf_paragraph(resume.summary.strip(), styles["body"]))
    if resume.skill_categories:
        _pdf_section(story, "Skills", styles)
        for category in resume.skill_categories:
            if category.skills:
                story.append(Paragraph(f"<b>{escape(category.category)}:</b> {escape(' · '.join(skill for skill in category.skills if skill.strip()))}", styles["body"]))
    elif resume.skills:
        _pdf_section(story, "Skills", styles)
        story.append(_pdf_paragraph(" · ".join(skill for skill in resume.skills if skill.strip()), styles["body"]))
    if resume.experience:
        _pdf_section(story, "Experience", styles)
        for item in resume.experience:
            details = " · ".join(part for part in (item.company, item.location) if part)
            dates = " – ".join(part for part in (item.start_date, item.end_date) if part)
            meta = " | ".join(part for part in (details, dates) if part)
            group = [Paragraph(f"<b>{escape(item.role or 'Role')}</b>", styles["entry"])]
            if meta:
                group.append(_pdf_paragraph(meta, styles["meta"]))
            if item.bullets:
                bullet_items = [ListItem(_pdf_paragraph(bullet.text.strip(), styles["body"]), leftIndent=9) for bullet in item.bullets if bullet.text.strip()]
                if bullet_items:
                    group.append(ListFlowable(bullet_items, bulletType="bullet", start="circle", leftIndent=12, bulletFontName=styles["body"].fontName, bulletFontSize=6, spaceAfter=3))
            story.append(KeepTogether(group))
    if resume.projects:
        _pdf_section(story, "Projects", styles)
        for project in resume.projects:
            title = f"<b>{escape(project.name or 'Project')}</b>"
            if project.technologies:
                title += f"  <font color='#68738a'><i>{escape(', '.join(project.technologies))}</i></font>"
            group = [Paragraph(title, styles["entry"])]
            if project.description.strip():
                group.append(_pdf_paragraph(project.description.strip(), styles["body"]))
            story.append(KeepTogether(group))
    if resume.achievements:
        _pdf_section(story, "Achievements", styles)
        items = [ListItem(_pdf_paragraph(item.text.strip(), styles["body"]), leftIndent=9) for item in resume.achievements if item.text.strip()]
        if items:
            story.append(ListFlowable(items, bulletType="bullet", start="circle", leftIndent=12, bulletFontName=styles["body"].fontName, bulletFontSize=6, spaceAfter=3))
    if resume.education:
        _pdf_section(story, "Education", styles)
        for item in resume.education:
            details = " · ".join(part for part in (item.institution, " – ".join(p for p in (item.start_date, item.end_date) if p)) if part)
            group = [Paragraph(f"<b>{escape(item.qualification or 'Qualification')}</b>", styles["entry"])]
            if details:
                group.append(_pdf_paragraph(details, styles["meta"]))
            story.append(KeepTogether(group))
    certificates = [item.name for item in resume.certificates if item.name.strip()]
    if certificates:
        _pdf_section(story, "Certifications", styles)
        items = [ListItem(_pdf_paragraph(name, styles["body"]), leftIndent=9) for name in certificates]
        story.append(ListFlowable(items, bulletType="bullet", start="circle", leftIndent=12, bulletFontName=styles["body"].fontName, bulletFontSize=6, spaceAfter=3))
    if resume.publications:
        _pdf_section(story, "Publications", styles)
        items = []
        for publication in resume.publications:
            if not publication.title.strip():
                continue
            details = " · ".join(value for value in (publication.venue, publication.date, publication.link) if value)
            text = f"<b>{escape(publication.title)}</b>"
            if details:
                text += f" — {escape(details)}"
            if publication.description.strip():
                text += f". {escape(publication.description.strip())}"
            items.append(ListItem(Paragraph(text, styles["body"]), leftIndent=9))
        if items:
            story.append(ListFlowable(items, bulletType="bullet", start="circle", leftIndent=12, bulletFontName=styles["body"].fontName, bulletFontSize=6, spaceAfter=3))
    for custom_section in resume.custom_sections:
        fields = [field for field in custom_section.fields if field.value.strip()]
        if not custom_section.title.strip() or not fields:
            continue
        _pdf_section(story, custom_section.title.strip(), styles)
        items = [
            ListItem(_pdf_paragraph(
                f"{field.label.strip()}: {field.value.strip()}" if field.label.strip() else field.value.strip(),
                styles["body"],
            ), leftIndent=9)
            for field in fields
        ]
        story.append(ListFlowable(items, bulletType="bullet", start="circle", leftIndent=12, bulletFontName=styles["body"].fontName, bulletFontSize=6, spaceAfter=3))
    if resume.references:
        _pdf_section(story, "Professional References", styles)
        for reference in resume.references[:2]:
            details = " · ".join(value.strip() for value in (
                reference.title,
                reference.organization,
                f"Professional relationship: {reference.relationship}" if reference.relationship else "",
                reference.email,
                reference.phone,
            ) if value and value.strip())
            group = [Paragraph(f"<b>{escape(reference.name)}</b>", styles["entry"])]
            if details:
                group.append(_pdf_paragraph(details, styles["meta"]))
            story.append(KeepTogether(group))

    def page_footer(canvas, _doc):
        canvas.saveState()
        canvas.setFont("Helvetica", 8)
        canvas.setFillColor(_pdf_color("#8a94a5"))
        canvas.drawRightString(profile["page_width_pt"] - profile["margin_right_pt"], profile["margin_bottom_pt"] / 2, str(canvas.getPageNumber()))
        canvas.restoreState()

    document.build(story, onFirstPage=page_footer, onLaterPages=page_footer)
    output.seek(0)
    return output


def render_cover_letter_pdf(
    letter: CoverLetterDocument,
    template: TemplateName = "match",
    format_profile: dict | None = None,
) -> BytesIO:
    profile = resolve_format_profile(template, format_profile)
    output = BytesIO()
    document, profile = _pdf_document(profile, output, template)
    styles = _pdf_styles(profile, template)
    story: list = [Paragraph(escape(letter.personal.name or "Candidate Name"), styles["name"])]
    contact = "<br/>".join(escape(line) for line in _contact_lines(letter.personal))
    if contact:
        story.append(Paragraph(contact, styles["contact"]))
    story.append(Spacer(1, 14))
    if letter.opening.strip():
        story.append(_pdf_paragraph(letter.opening.strip(), styles["body"]))
    for paragraph in letter.body:
        if paragraph.text.strip():
            story.append(_pdf_paragraph(paragraph.text.strip(), styles["body"]))
    if letter.closing.strip():
        story.append(_pdf_paragraph(letter.closing.strip(), styles["body"]))

    def page_footer(canvas, _doc):
        canvas.saveState()
        canvas.setFont("Helvetica", 8)
        canvas.setFillColor(_pdf_color("#8a94a5"))
        canvas.drawRightString(profile["page_width_pt"] - profile["margin_right_pt"], profile["margin_bottom_pt"] / 2, str(canvas.getPageNumber()))
        canvas.restoreState()

    document.build(story, onFirstPage=page_footer, onLaterPages=page_footer)
    output.seek(0)
    return output
