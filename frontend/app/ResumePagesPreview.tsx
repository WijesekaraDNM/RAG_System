"use client";

import { CSSProperties, ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react";

type ResumeFormatProfile = {
  page_width_pt: number;
  page_height_pt: number;
  margin_top_pt: number;
  margin_bottom_pt: number;
  margin_left_pt: number;
  margin_right_pt: number;
  font_family: string;
  accent_color: string;
  text_color: string;
  name_color: string;
  header_alignment: "left" | "center" | "right";
};
type ResumeTemplate = "match" | "classic" | "modern";

const FALLBACK_PROFILE: ResumeFormatProfile = {
  page_width_pt: 595.28,
  page_height_pt: 841.89,
  margin_top_pt: 42,
  margin_bottom_pt: 42,
  margin_left_pt: 48,
  margin_right_pt: 48,
  font_family: "Arial",
  accent_color: "#1b314f",
  text_color: "#2d3644",
  name_color: "#1b314f",
  header_alignment: "center",
};

type ResumePreviewDocument = {
  personal?: { name?: string | null; email?: string | null; phone?: string | null; location?: string | null; linkedin?: string | null; portfolio?: string | null };
  summary?: string;
  skills?: string[];
  skill_categories?: { category: string; skills: string[] }[];
  experience?: { role: string; company: string; location?: string | null; start_date?: string | null; end_date?: string | null; bullets?: { text: string }[] }[];
  achievements?: { text: string }[];
  projects?: { name: string; description: string; technologies?: string[] }[];
  custom_sections?: { title: string; fields: { label: string; value: string }[] }[];
  education?: { qualification: string; institution: string; start_date?: string | null; end_date?: string | null }[];
  certificates?: { name: string }[];
  publications?: { title: string; description?: string; venue?: string | null; date?: string | null; link?: string | null }[];
  references?: { name: string; title: string; organization: string; relationship: string; email: string; phone: string }[];
};

type ResumeBlock = { key: string; content: ReactNode };

function buildResumeBlocks(document: ResumePreviewDocument): ResumeBlock[] {
  const blocks: ResumeBlock[] = [];
  const add = (key: string, content: ReactNode) => blocks.push({ key, content });
  const contact = [document.personal?.email, document.personal?.phone, document.personal?.location, document.personal?.linkedin, document.personal?.portfolio].filter(Boolean).join(" · ");

  add("identity", <header className="resume-paper-header"><h2>{document.personal?.name || "Candidate Name"}</h2><p>{contact}</p></header>);
  if (document.summary) add("summary", <section><h3>Professional Summary</h3><p>{document.summary}</p></section>);
  if (document.skill_categories?.length) add("skills", <section><h3>Skills</h3>{document.skill_categories.map((category, index) => <p key={`skill-category-${index}`}><strong>{category.category}:</strong> {category.skills.join(" · ")}</p>)}</section>);
  else if (document.skills?.length) add("skills", <section><h3>Skills</h3><p>{document.skills.join(" · ")}</p></section>);
  if (document.experience?.length) {
    add("experience-heading", <h3 className="resume-flow-heading">Experience</h3>);
    document.experience.forEach((item, index) => add(`experience-${index}`, <div className="preview-entry"><strong>{item.role}</strong><span>{[item.company, item.location, [item.start_date, item.end_date].filter(Boolean).join(" – ")].filter(Boolean).join(" · ")}</span>{item.bullets?.length ? <ul>{item.bullets.map((bullet, bulletIndex) => <li key={`${bulletIndex}-${bullet.text}`}>{bullet.text}</li>)}</ul> : <em>Achievements not provided</em>}</div>));
  }
  if (document.projects?.length) {
    add("projects-heading", <h3 className="resume-flow-heading">Projects</h3>);
    document.projects.forEach((project, index) => add(`project-${index}`, <div className="preview-entry"><strong>{project.name}</strong>{project.technologies?.length ? <span>{project.technologies.join(" · ")}</span> : null}<p>{project.description}</p></div>));
  }
  if (document.achievements?.length) add("achievements", <section><h3>Achievements</h3><ul>{document.achievements.map((item, index) => <li key={`achievement-${index}`}>{item.text}</li>)}</ul></section>);
  document.custom_sections?.forEach((section, index) => {
    const fields = section.fields.filter((field) => field.value.trim());
    if (section.title.trim() && fields.length) add(`custom-section-${index}`, <section><h3>{section.title}</h3><ul>{fields.map((field, fieldIndex) => <li key={`custom-field-${fieldIndex}`}><strong>{field.label ? `${field.label}: ` : ""}</strong>{field.value}</li>)}</ul></section>);
  });
  if (document.education?.length) {
    add("education-heading", <h3 className="resume-flow-heading">Education</h3>);
    document.education.forEach((item, index) => add(`education-${index}`, <div className="preview-entry"><strong>{item.qualification}</strong><span>{[item.institution, [item.start_date, item.end_date].filter(Boolean).join(" – ")].filter(Boolean).join(" · ")}</span></div>));
  }
  if (document.certificates?.length) add("certifications", <section><h3>Certifications</h3><ul>{document.certificates.map((item, index) => <li key={`certificate-${index}`}>{item.name}</li>)}</ul></section>);
  if (document.publications?.length) add("publications", <section><h3>Publications</h3><ul>{document.publications.map((item, index) => <li key={`publication-${index}`}><strong>{item.title}</strong>{[item.venue, item.date, item.link].filter(Boolean).length ? ` — ${[item.venue, item.date, item.link].filter(Boolean).join(" · ")}` : ""}{item.description ? `: ${item.description}` : ""}</li>)}</ul></section>);
  if (document.references?.length) {
    add("references-heading", <h3 className="resume-flow-heading">Professional References</h3>);
    document.references.forEach((reference, index) => add(`reference-${index}`, <div className="preview-entry"><strong>{reference.name}</strong><span>{[reference.title, reference.organization, reference.relationship ? `Professional relationship: ${reference.relationship}` : "", reference.email, reference.phone].filter(Boolean).join(" · ")}</span></div>));
  }
  return blocks;
}

function samePages(left: number[][], right: number[][]) {
  return left.length === right.length && left.every((page, index) => page.length === right[index]?.length && page.every((block, blockIndex) => block === right[index][blockIndex]));
}

export default function ResumePagesPreview({
  document,
  formatProfile,
  template,
}: {
  document: ResumePreviewDocument;
  formatProfile?: ResumeFormatProfile;
  template: ResumeTemplate;
}) {
  const blocks = useMemo(() => buildResumeBlocks(document), [document]);
  const measureBodyRef = useRef<HTMLDivElement>(null);
  const pageBodyRef = useRef<HTMLDivElement>(null);
  const [pages, setPages] = useState<number[][]>([]);
  const activeProfile = template === "match" ? formatProfile ?? FALLBACK_PROFILE : {
    ...FALLBACK_PROFILE,
    accent_color: template === "modern" ? "#2e63ae" : "#1b314f",
    name_color: "#1b314f",
  };
  const ratio = activeProfile.page_width_pt / activeProfile.page_height_pt;
  const contentWidth = Math.max(0.55, 1 - (activeProfile.margin_left_pt + activeProfile.margin_right_pt) / activeProfile.page_width_pt);
  const contentHeight = Math.max(0.55, 1 - (activeProfile.margin_top_pt + activeProfile.margin_bottom_pt) / activeProfile.page_height_pt);
  const previewStyle = {
    "--resume-page-ratio": String(ratio),
    "--resume-content-width-ratio": String(contentWidth),
    "--resume-content-height-ratio": String(contentHeight),
    "--resume-margin-top": `${activeProfile.margin_top_pt / activeProfile.page_height_pt * 100}%`,
    "--resume-margin-right": `${activeProfile.margin_right_pt / activeProfile.page_width_pt * 100}%`,
    "--resume-margin-bottom": `${activeProfile.margin_bottom_pt / activeProfile.page_height_pt * 100}%`,
    "--resume-margin-left": `${activeProfile.margin_left_pt / activeProfile.page_width_pt * 100}%`,
    "--resume-accent": activeProfile.accent_color,
    "--resume-text": activeProfile.text_color,
    "--resume-name": activeProfile.name_color,
    "--resume-font": activeProfile.font_family,
    "--resume-header-alignment": activeProfile.header_alignment,
  } as CSSProperties;

  useLayoutEffect(() => {
    const measureBody = measureBodyRef.current;
    const pageBody = pageBodyRef.current;
    if (!measureBody || !pageBody) return;

    let frame = 0;
    const paginate = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const availableHeight = pageBody.clientHeight;
        if (!availableHeight) return;
        measureBody.style.width = `${pageBody.clientWidth}px`;
        const heights = Array.from(measureBody.children, (element) => (element as HTMLElement).getBoundingClientRect().height);
        const nextPages: number[][] = [[]];
        let usedHeight = 0;
        heights.forEach((height, index) => {
          const gap = nextPages[nextPages.length - 1].length ? 8 : 0;
          if (usedHeight + gap + height > availableHeight && nextPages[nextPages.length - 1].length) {
            nextPages.push([]);
            usedHeight = 0;
          }
          const currentPage = nextPages[nextPages.length - 1];
          usedHeight += (currentPage.length ? 8 : 0) + height;
          currentPage.push(index);
        });
        setPages((current) => samePages(current, nextPages) ? current : nextPages);
      });
    };

    const observer = new ResizeObserver(paginate);
    observer.observe(pageBody);
    observer.observe(measureBody);
    window.addEventListener("resize", paginate);
    paginate();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", paginate);
    };
  }, [blocks]);

  const pageGroups = pages.length ? pages : [blocks.map((_, index) => index)];

  return <>
    <p className="preview-page-count">A4 page preview · {pageGroups.length} {pageGroups.length === 1 ? "page" : "pages"}</p>
    <div className="document-preview resume-preview-scroll" style={previewStyle}>
      <div className="resume-pages-stack">
        {pageGroups.map((page, pageIndex) => <article className="resume-page" key={`page-${pageIndex}`}>
          <div className="resume-page-content" ref={pageIndex === 0 ? pageBodyRef : undefined}>
            {page.map((blockIndex) => <div className="resume-flow-block" key={blocks[blockIndex].key}>{blocks[blockIndex].content}</div>)}
          </div>
          <span className="resume-page-number">{pageIndex + 1}</span>
        </article>)}
      </div>
      <div className="resume-measure" aria-hidden="true"><div className="resume-measure-body" ref={measureBodyRef}>{blocks.map((block) => <div className="resume-flow-block" data-resume-block key={block.key}>{block.content}</div>)}</div></div>
    </div>
  </>;
}
