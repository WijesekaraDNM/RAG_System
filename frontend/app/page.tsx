"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import ResumePagesPreview from "./ResumePagesPreview";

type DocumentItem = {
  id: number;
  type: "cv" | "cover_letter" | "certificate" | "project" | "other";
  path: string;
};
type Message = { role: "assistant" | "user"; content: string };
type ExperienceItem = { role: string; company: string; location?: string | null; start_date?: string | null; end_date?: string | null; achievements: string[]; evidence_ids: number[] };
type EducationItem = { qualification: string; institution: string; start_date?: string | null; end_date?: string | null; evidence_ids: number[] };
type ProjectItem = { name: string; description: string; technologies: string[]; achievements?: string[]; evidence_ids: number[] };
type CertificateItem = { name: string; issuer?: string | null; date?: string | null; evidence_ids: number[] };
type ProfessionalReference = { name: string; title: string; organization: string; relationship: string; email: string; phone: string; is_non_relative: boolean; permission_confirmed: boolean };
type SkillCategory = { category: string; skills: string[] };
type PublicationItem = { title: string; description: string; venue?: string | null; date?: string | null; link?: string | null; evidence_ids: number[] };
type CustomSectionField = { label: string; value: string };
type CustomSection = { title: string; fields: CustomSectionField[] };
type Profile = {
  personal: { name?: string | null; email?: string | null; phone?: string | null; location?: string | null; linkedin?: string | null; portfolio?: string | null };
  summary: string;
  skills: string[];
  skill_categories: SkillCategory[];
  experience: ExperienceItem[];
  achievements: string[];
  education: EducationItem[];
  projects: ProjectItem[];
  custom_sections: CustomSection[];
  certificates: CertificateItem[];
  publications: PublicationItem[];
  languages: string[];
  references: ProfessionalReference[];
};
type JobAnalysis = {
  title: string;
  company: string;
  location?: string | null;
  work_mode?: string | null;
  required_skills: string[];
  preferred_skills: string[];
  responsibilities: string[];
  experience?: string | null;
};
type ContactDetails = {
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  location?: string | null;
  linkedin?: string | null;
  portfolio?: string | null;
};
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
type ResumePreview = {
  personal?: ContactDetails;
  summary?: string;
  skills?: string[];
  experience?: { role: string; company: string; location?: string | null; start_date?: string | null; end_date?: string | null; bullets?: { text: string }[] }[];
  achievements?: { text: string }[];
  projects?: { name: string; description: string; technologies?: string[] }[];
  custom_sections?: CustomSection[];
  education?: { qualification: string; institution: string; start_date?: string | null; end_date?: string | null }[];
  certificates?: { name: string }[];
  publications?: { title: string; description?: string; venue?: string | null; date?: string | null; link?: string | null }[];
  references?: ProfessionalReference[];
};
type CoverLetterPreview = {
  personal?: ContactDetails;
  opening?: string;
  body?: { text: string }[];
  closing?: string;
};
type GeneratedResult = {
  id: number;
  document_type: "resume" | "cover_letter";
  document: ResumePreview | CoverLetterPreview;
  formatting_profile?: ResumeFormatProfile;
  verification: {
    status: string;
    semantic_fact_check_performed: boolean;
    errors: string[];
    cited_evidence_ids: number[];
    profile_attested_items?: string[];
  };
};
type Tab = "chat" | "profile" | "tailor";

const DOC_TYPES = [
  { value: "cv", label: "CV / Resume" },
  { value: "cover_letter", label: "Cover letter" },
  { value: "certificate", label: "Certificate" },
  { value: "project", label: "Project" },
  { value: "other", label: "Other" },
] as const;
const QUICK_PROMPTS = [
  "Summarize my strongest qualifications",
  "What experience should I highlight?",
  "Which skills appear in my uploaded documents?",
];

async function jsonRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, cache: "no-store" });
  const text = await response.text();
  let payload: unknown;
  try {
    payload = text ? JSON.parse(text) : {};
  } catch {
    payload = { detail: text };
  }
  if (!response.ok) {
    const detail = payload && typeof payload === "object" && "detail" in payload
      ? String(payload.detail)
      : text || `Request failed (${response.status}).`;
    throw new Error(detail);
  }
  return payload as T;
}

function documentName(path: string) {
  return path.split("/").pop() || path;
}

function formatLabel(value: string) {
  return value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function parseCommaSeparated(value: string) {
  return value.split(",").map((item) => item.trim()).filter(Boolean);
}

function splitAchievement(value: string) {
  const [title, ...details] = value.split("|").map((part) => part.trim()).filter(Boolean);
  return { title: title || value, details: details.join(" · ") };
}

function primaryCustomFieldIndex(fields: CustomSectionField[]) {
  const primaryLabels = ["title", "role", "position", "award", "achievement", "name", "event", "competition"];
  const matchingIndex = fields.findIndex((field) => primaryLabels.includes(field.label.trim().toLocaleLowerCase()) && field.value.trim());
  return matchingIndex >= 0 ? matchingIndex : fields.findIndex((field) => field.value.trim());
}

function isResumePreview(document: GeneratedResult["document"]): document is ResumePreview {
  return "summary" in document || "experience" in document || "skills" in document;
}

function normalizeProfile(value: Partial<Profile>): Profile {
  const certificates = (value.certificates ?? []) as (CertificateItem | string)[];
  return {
    personal: {
      name: value.personal?.name ?? "",
      email: value.personal?.email ?? "",
      phone: value.personal?.phone ?? "",
      location: value.personal?.location ?? "",
      linkedin: value.personal?.linkedin ?? "",
      portfolio: value.personal?.portfolio ?? "",
    },
    summary: value.summary ?? "",
    skills: value.skills ?? [],
    skill_categories: value.skill_categories ?? [],
    experience: (value.experience ?? []).map((item) => ({
      ...item,
      role: item.role ?? "",
      company: item.company ?? "",
      location: item.location ?? "",
      start_date: item.start_date ?? "",
      end_date: item.end_date ?? "",
      achievements: item.achievements ?? [],
      evidence_ids: item.evidence_ids ?? [],
    })),
    achievements: value.achievements ?? [],
    education: (value.education ?? []).map((item) => ({
      ...item,
      qualification: item.qualification ?? "",
      institution: item.institution ?? "",
      start_date: item.start_date ?? "",
      end_date: item.end_date ?? "",
      evidence_ids: item.evidence_ids ?? [],
    })),
    projects: (value.projects ?? []).map((item) => ({
      ...item,
      name: item.name ?? "",
      description: Array.isArray(item.description) ? item.description.join(" ") : item.description ?? "",
      technologies: item.technologies ?? [],
      achievements: item.achievements ?? [],
      evidence_ids: item.evidence_ids ?? [],
    })),
    custom_sections: (value.custom_sections ?? []).map((section) => {
      const legacySection = section as CustomSection & { entries?: string[] };
      return {
        title: section.title ?? "",
        fields: section.fields?.map((field) => ({ label: field.label ?? "", value: field.value ?? "" }))
          ?? legacySection.entries?.map((entry) => ({ label: "Item", value: entry }))
          ?? [],
      };
    }),
    certificates: certificates.map((item) => typeof item === "string"
      ? { name: item, issuer: "", date: "", evidence_ids: [] }
      : { ...item, name: item.name ?? "", issuer: item.issuer ?? "", date: item.date ?? "", evidence_ids: item.evidence_ids ?? [] }),
    publications: value.publications ?? [],
    languages: value.languages ?? [],
    references: (value.references ?? []).map((reference) => ({
      name: reference.name ?? "",
      title: reference.title ?? "",
      organization: reference.organization ?? "",
      relationship: reference.relationship ?? "",
      email: reference.email ?? "",
      phone: reference.phone ?? "",
      is_non_relative: reference.is_non_relative ?? false,
      permission_confirmed: reference.permission_confirmed ?? false,
    })),
  };
}

export default function Home() {
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [messages, setMessages] = useState<Message[]>([
    { role: "assistant", content: "Ask about your uploaded experience, skills, projects, or qualifications. I’ll answer from your knowledge base." },
  ]);
  const [tab, setTab] = useState<Tab>("chat");
  const [question, setQuestion] = useState("");
  const [docType, setDocType] = useState<DocumentItem["type"]>("cv");
  const [file, setFile] = useState<File | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileDraft, setProfileDraft] = useState<Profile | null>(null);
  const [skillsText, setSkillsText] = useState("");
  const [languagesText, setLanguagesText] = useState("");
  const [achievementsText, setAchievementsText] = useState("");
  const [editingProfile, setEditingProfile] = useState(false);
  const [profileVerified, setProfileVerified] = useState(false);
  const [wasProfileVerified, setWasProfileVerified] = useState(false);
  const [jobText, setJobText] = useState("");
  const [jobAnalysis, setJobAnalysis] = useState<JobAnalysis | null>(null);
  const [documentType, setDocumentType] = useState<"resume" | "cover_letter">("resume");
  const [templateName, setTemplateName] = useState<"match" | "classic" | "modern">("match");
  const [generated, setGenerated] = useState<GeneratedResult | null>(null);
  const [loadingDocs, setLoadingDocs] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [asking, setAsking] = useState(false);
  const [working, setWorking] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadingFormat, setDownloadingFormat] = useState<"docx" | "pdf" | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messageListRef = useRef<HTMLDivElement>(null);
  const jobTextRef = useRef("");

  async function loadDocuments() {
    setLoadingDocs(true);
    try {
      setDocuments(await jsonRequest<DocumentItem[]>("/api/doc"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load documents.");
    } finally {
      setLoadingDocs(false);
    }
  }

  async function loadProfile() {
    try {
      const data = await jsonRequest<{ profile: Profile; verified: boolean }>("/api/profile");
      setProfile(normalizeProfile(data.profile));
      setProfileVerified(data.verified);
    } catch {
      // A missing profile is expected before the user extracts one.
    }
  }

  useEffect(() => {
    void loadDocuments();
    void loadProfile();
  }, []);

  useEffect(() => {
    messageListRef.current?.scrollTo({ top: messageListRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, asking]);

  async function uploadDocument(event: FormEvent) {
    event.preventDefault();
    if (!file) return;
    setUploading(true);
    setError("");
    setNotice("");
    const formData = new FormData();
    formData.append("file", file);
    formData.append("doc_type", docType);
    try {
      await jsonRequest("/api/doc", { method: "POST", body: formData });
      await loadDocuments();
      setFile(null);
      setProfileVerified(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
      setNotice("Document uploaded and added to your searchable knowledge base.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setUploading(false);
    }
  }

  async function deleteDocument(id: number, name: string) {
    if (!window.confirm(`Delete “${name}”? This cannot be undone.`)) return;
    setError("");
    try {
      await jsonRequest(`/api/doc?id=${id}`, { method: "DELETE" });
      setDocuments((current) => current.filter((item) => item.id !== id));
      setProfile(null);
      setProfileVerified(false);
      setNotice("Document deleted. Extract a profile again to refresh your candidate facts.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed.");
    }
  }

  async function askQuestion(prompt?: string) {
    const value = (prompt ?? question).trim();
    if (!value || asking) return;
    setAsking(true);
    setError("");
    setQuestion("");
    setMessages((current) => [...current, { role: "user", content: value }]);
    try {
      const data = await jsonRequest<{ answer: string }>("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: value }),
      });
      setMessages((current) => [...current, { role: "assistant", content: data.answer }]);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not answer your question.";
      setMessages((current) => [...current, { role: "assistant", content: "I could not reach the knowledge base. Check that the backend is running and try again." }]);
      setError(message);
    } finally {
      setAsking(false);
    }
  }

  async function extractProfile() {
    setWorking(true);
    setError("");
    setNotice("");
    try {
      const data = await jsonRequest<{ profile: Profile; verified: boolean }>("/api/profile/extract", { method: "POST" });
      const extracted = normalizeProfile(data.profile);
      setProfile(extracted);
      setProfileDraft(null);
      setEditingProfile(false);
      setProfileVerified(data.verified);
      setTab("profile");
      setNotice("Profile extracted. Review it carefully, then confirm it before generating tailored documents.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not extract profile.");
    } finally {
      setWorking(false);
    }
  }

  async function confirmProfile() {
    setConfirming(true);
    setError("");
    try {
      await jsonRequest("/api/profile/confirm", { method: "POST" });
      setProfileVerified(true);
      setNotice("Profile confirmed. You can now generate job-tailored documents.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not confirm profile.");
    } finally {
      setConfirming(false);
    }
  }

  function startProfileEdit() {
    if (!profile) return;
    setWasProfileVerified(profileVerified);
    const draft = normalizeProfile(profile);
    setProfileDraft(draft);
    setSkillsText(draft.skills.join(", "));
    setLanguagesText(draft.languages.join(", "));
    setAchievementsText(draft.achievements.join("\n"));
    setEditingProfile(true);
    setProfileVerified(false);
    setError("");
    setNotice("Edit the extracted information, then save. You will need to confirm the saved profile again.");
  }

  function cancelProfileEdit() {
    setProfileDraft(null);
    setEditingProfile(false);
    setSkillsText("");
    setLanguagesText("");
    setAchievementsText("");
    setProfileVerified(wasProfileVerified);
    setError("");
    setNotice("");
  }

  function updateProfilePersonal(field: keyof Profile["personal"], value: string) {
    setProfileDraft((current) => current ? {
      ...current,
      personal: { ...current.personal, [field]: value },
    } : current);
  }

  function updateProfileField(field: "summary", value: string) {
    setProfileDraft((current) => current ? { ...current, [field]: value } : current);
  }

  function updateExperience(index: number, patch: Partial<ExperienceItem>) {
    setProfileDraft((current) => current ? {
      ...current,
      experience: current.experience.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item),
    } : current);
  }

  function updateEducation(index: number, patch: Partial<EducationItem>) {
    setProfileDraft((current) => current ? {
      ...current,
      education: current.education.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item),
    } : current);
  }

  function updateProject(index: number, patch: Partial<ProjectItem>) {
    setProfileDraft((current) => current ? {
      ...current,
      projects: current.projects.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item),
    } : current);
  }

  function updateCustomSection(index: number, patch: Partial<CustomSection>) {
    setProfileDraft((current) => current ? {
      ...current,
      custom_sections: current.custom_sections.map((section, sectionIndex) => sectionIndex === index ? { ...section, ...patch } : section),
    } : current);
  }

  function updateCertificate(index: number, patch: Partial<CertificateItem>) {
    setProfileDraft((current) => current ? {
      ...current,
      certificates: current.certificates.map((item, itemIndex) => {
        const certificate = typeof item === "string" ? { name: item, evidence_ids: [] } : item;
        return itemIndex === index ? { ...certificate, ...patch } : certificate;
      }),
    } : current);
  }

  function updatePublication(index: number, patch: Partial<PublicationItem>) {
    setProfileDraft((current) => current ? {
      ...current,
      publications: current.publications.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item),
    } : current);
  }

  function updateReference(index: number, patch: Partial<ProfessionalReference>) {
    setProfileDraft((current) => current ? {
      ...current,
      references: current.references.map((reference, referenceIndex) =>
        referenceIndex === index ? { ...reference, ...patch } : reference,
      ),
    } : current);
  }

  async function saveProfileEdit(event: FormEvent) {
    event.preventDefault();
    if (!profileDraft || savingProfile) return;
    const skills = parseCommaSeparated(skillsText);
    const selectedSkills = new Set(skills.map((skill) => skill.toLocaleLowerCase()));
    setSavingProfile(true);
    setError("");
    setNotice("");
    try {
      const saved = await jsonRequest<{ profile: Profile; verified: boolean }>("/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...profileDraft,
          skills,
          achievements: achievementsText.split("\n").map((item) => item.trim()).filter(Boolean),
          skill_categories: (() => {
            const categories = profileDraft.skill_categories.map((category) => ({
              ...category,
              skills: category.skills.filter((skill) => selectedSkills.has(skill.toLocaleLowerCase())),
            })).filter((category) => category.skills.length > 0);
            const categorized = new Set(categories.flatMap((category) => category.skills.map((skill) => skill.toLocaleLowerCase())));
            const uncategorized = skills.filter((skill) => !categorized.has(skill.toLocaleLowerCase()));
            return uncategorized.length ? [...categories, { category: "Additional Skills", skills: uncategorized }] : categories;
          })(),
          languages: parseCommaSeparated(languagesText),
        }),
      });
      setProfile(normalizeProfile(saved.profile));
      setProfileDraft(null);
      setEditingProfile(false);
      setSkillsText("");
      setLanguagesText("");
      setAchievementsText("");
      setProfileVerified(false);
      setNotice("Profile saved. Confirm it again after reviewing your changes.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save profile.");
    } finally {
      setSavingProfile(false);
    }
  }

  async function analyzeJob(event: FormEvent) {
    event.preventDefault();
    const posting = jobText;
    if (!posting.trim()) return;
    setWorking(true);
    setError("");
    setNotice("");
    setGenerated(null);
    try {
      const result = await jsonRequest<JobAnalysis>("/api/jobs/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ job_posting: posting }),
      });
      if (jobTextRef.current !== posting) return;
      setJobAnalysis(result);
      setNotice("Job posting analyzed. Check the extracted requirements before generating.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not analyze job posting.");
    } finally {
      setWorking(false);
    }
  }

  async function generateDocument() {
    if (!jobText.trim()) return;
    setWorking(true);
    setError("");
    setNotice("");
    try {
      const result = await jsonRequest<GeneratedResult>("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          document_type: documentType,
          job_posting: jobText,
          job_requirements: jobAnalysis ?? undefined,
        }),
      });
      setGenerated(result);
      setJobAnalysis(null);
      setNotice(`${formatLabel(documentType)} generated. Review the content and evidence status before using it.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not generate document.");
    } finally {
      setWorking(false);
    }
  }

  async function downloadGeneratedDocument(fileFormat: "docx" | "pdf") {
    if (!generated || downloading) return;
    setDownloading(true);
    setDownloadingFormat(fileFormat);
    setError("");
    try {
      const response = await fetch(
        `/api/generated/${generated.id}/download?template=${templateName}&format=${fileFormat}`,
        { cache: "no-store" },
      );
      if (!response.ok) {
        const detail = await response.text();
        let message = detail || "Could not download the document.";
        try {
          const parsed = JSON.parse(detail) as { detail?: string };
          message = parsed.detail || message;
        } catch {
          // Use plain text if the API did not return JSON.
        }
        throw new Error(message);
      }

      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = `${generated.document_type === "resume" ? "jobpilot-resume" : "jobpilot-cover-letter"}-${generated.id}.${fileFormat}`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(objectUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not download the document.");
    } finally {
      setDownloading(false);
      setDownloadingFormat(null);
    }
  }

  function onSubmitQuestion(event: FormEvent) {
    event.preventDefault();
    void askQuestion();
  }

  const skillCount = profile?.skills?.length ?? 0;
  const experienceCount = profile?.experience?.length ?? 0;

  return (
    <main className="app-shell">
      <button className="mobile-menu" type="button" aria-label="Toggle document panel" onClick={() => setSidebarOpen((open) => !open)}>
        <span /><span /><span />
      </button>
      {sidebarOpen && <button className="sidebar-backdrop" aria-label="Close document panel" onClick={() => setSidebarOpen(false)} />}

      <aside className={`sidebar ${sidebarOpen ? "sidebar-open" : ""}`}>
        <div className="brand">
          <div className="brand-mark">J</div>
          <div><strong>JobPilot</strong><span>Career copilot</span></div>
        </div>

        <div className="sidebar-heading"><span>My documents</span><span className="count-badge">{documents.length}</span></div>
        <div className="document-list">
          {loadingDocs ? <div className="empty-state small">Loading documents…</div> : documents.length === 0 ? (
            <div className="empty-state"><div className="empty-icon">＋</div><strong>No documents yet</strong><span>Upload a CV to begin</span></div>
          ) : documents.map((document) => (
            <div className="document-row" key={document.id}>
              <div className="file-icon">{document.type === "cv" ? "CV" : document.type === "certificate" ? "CERT" : "DOC"}</div>
              <div className="document-info"><strong title={documentName(document.path)}>{documentName(document.path)}</strong><span>{DOC_TYPES.find((type) => type.value === document.type)?.label}</span></div>
              <button type="button" className="delete-button" aria-label={`Delete ${documentName(document.path)}`} onClick={() => void deleteDocument(document.id, documentName(document.path))}>×</button>
            </div>
          ))}
        </div>

        <form className="upload-card" onSubmit={uploadDocument}>
          <label htmlFor="doc-type">Document type</label>
          <select id="doc-type" value={docType} onChange={(event) => setDocType(event.target.value as DocumentItem["type"])}>
            {DOC_TYPES.map((type) => <option value={type.value} key={type.value}>{type.label}</option>)}
          </select>
          <input ref={fileInputRef} id="document-file" className="visually-hidden" type="file" accept=".pdf,.docx,.txt,.md,.png,.jpg,.jpeg,.webp" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
          <label className={`drop-zone ${file ? "has-file" : ""}`} htmlFor="document-file">
            <span className="upload-symbol">↑</span><span>{file ? file.name : "Choose a document"}</span><small>{file ? `${(file.size / 1024 / 1024).toFixed(2)} MB` : "PDF, DOCX, TXT, MD or image · max 10 MB"}</small>
          </label>
          <button className="upload-button" type="submit" disabled={!file || uploading}>{uploading ? "Uploading and indexing…" : "Upload document"}</button>
        </form>
      </aside>

      <section className="workspace-panel">
        <header className="workspace-header">
          <div><p>Private career workspace</p><h1>Build your next application</h1></div>
          <div className={`status ${documents.length ? "" : "status-idle"}`}><span />{documents.length ? "Knowledge base ready" : "Add a document to begin"}</div>
        </header>

        <nav className="workspace-tabs" aria-label="Career workspace sections">
          <button className={tab === "chat" ? "active" : ""} onClick={() => setTab("chat")} type="button"><span>✦</span> Ask JobPilot</button>
          <button className={tab === "profile" ? "active" : ""} onClick={() => setTab("profile")} type="button"><span>◉</span> My profile</button>
          <button className={tab === "tailor" ? "active" : ""} onClick={() => setTab("tailor")} type="button"><span>↗</span> Tailor documents</button>
        </nav>

        {(error || notice) && <div className={`feedback-banner ${error ? "error-banner" : "notice-banner"}`} role={error ? "alert" : "status"}>
          <span>{error || notice}</span><button type="button" aria-label="Dismiss message" onClick={() => { setError(""); setNotice(""); }}>×</button>
        </div>}

        {tab === "chat" && 
          <section className="chat-workspace" aria-label="Ask JobPilot">
            <div className="chat-intro"><span className="eyebrow">Grounded in your documents</span><h2>What would you like to know?</h2><p>JobPilot searches your uploaded documents and cites evidence in its answers.</p></div>
            <div className="message-list" ref={messageListRef}>
              {messages.map((message, index) => <div className={`message-row ${message.role}`} key={`${message.role}-${index}`}>
                {message.role === "assistant" && <div className="assistant-avatar">J</div>}
                <div className="message-bubble">{message.content}</div>
              </div>)}
              {asking && <div className="message-row assistant"><div className="assistant-avatar">J</div><div className="message-bubble typing"><i /><i /><i /></div></div>}
            </div>
            {messages.length === 1 && <div className="quick-prompts">{QUICK_PROMPTS.map((prompt) => <button type="button" key={prompt} onClick={() => void askQuestion(prompt)}>{prompt}</button>)}</div>}
            <form className="composer" onSubmit={onSubmitQuestion}>
              <textarea aria-label="Question" rows={1} placeholder="Ask about your CV, skills, or experience…" value={question} onChange={(event) => setQuestion(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void askQuestion(); } }} />
              <button type="submit" aria-label="Send question" disabled={!question.trim() || asking}>↑</button>
            </form>
          </section>
        }

        {tab === "profile" && 
          <section className="content-view">
            <div className="section-heading"><div><span className="eyebrow">Step 1 · Your source of truth</span><h2>Candidate profile</h2><p>Extract facts from your documents, review them, and confirm before using them to generate application materials.</p></div>
              <button className="primary-button" onClick={() => void extractProfile()} disabled={working || documents.length === 0}>{working ? "Extracting…" : profile ? "Re-extract profile" : "Extract profile"}</button></div>
            {!profile ? <div className="empty-card"><div className="empty-icon large">◎</div><h3>No profile extracted yet</h3><p>Upload your CV, certificates, and project notes, then extract a structured profile.</p></div> : <>
              <div className={`verification-strip ${editingProfile ? "review-needed" : profileVerified ? "verified" : "review-needed"}`}>
                <span className="verification-dot" />
                <div><strong>{editingProfile ? "Editing profile" : profileVerified ? "Profile confirmed" : "Review needed"}</strong><p>{editingProfile ? "Unconfirmed edits cannot be used to generate documents." : profileVerified ? "This profile can be used for tailored document generation." : "Check the extracted facts against your documents before confirming."}</p></div>
                {editingProfile ? <div className="profile-actions"><button className="secondary-button" type="button" onClick={cancelProfileEdit} disabled={savingProfile}>Cancel</button><button className="primary-button" type="submit" form="profile-edit-form" disabled={savingProfile}>{savingProfile ? "Saving…" : "Save changes"}</button></div> : <div className="profile-actions"><button className="secondary-button" type="button" onClick={startProfileEdit}>Edit profile</button>{!profileVerified && <button className="primary-button" type="button" onClick={() => void confirmProfile()} disabled={confirming}>{confirming ? "Confirming…" : "Confirm profile"}</button>}</div>}
              </div>
              {editingProfile && profileDraft ? <form id="profile-edit-form" className="profile-grid profile-editor" onSubmit={saveProfileEdit}>
                <article className="info-card profile-identity">
                  <span className="card-kicker">PERSONAL DETAILS</span>
                  <div className="editor-fields">
                    <label>Full name<input value={profileDraft.personal.name ?? ""} onChange={(event) => updateProfilePersonal("name", event.target.value)} /></label>
                    <label>Email<input type="email" value={profileDraft.personal.email ?? ""} onChange={(event) => updateProfilePersonal("email", event.target.value)} /></label>
                    <label>Phone<input value={profileDraft.personal.phone ?? ""} onChange={(event) => updateProfilePersonal("phone", event.target.value)} /></label>
                    <label>Location<input value={profileDraft.personal.location ?? ""} onChange={(event) => updateProfilePersonal("location", event.target.value)} /></label>
                    <label>LinkedIn URL<input value={profileDraft.personal.linkedin ?? ""} onChange={(event) => updateProfilePersonal("linkedin", event.target.value)} /></label>
                    <label>Portfolio URL<input value={profileDraft.personal.portfolio ?? ""} onChange={(event) => updateProfilePersonal("portfolio", event.target.value)} /></label>
                  </div>
                </article>
                <article className="info-card profile-summary"><label className="card-kicker" htmlFor="profile-summary">PROFESSIONAL SUMMARY</label><textarea id="profile-summary" className="editor-textarea" value={profileDraft.summary} onChange={(event) => updateProfileField("summary", event.target.value)} rows={6} /></article>
                <article className="info-card"><label className="card-kicker" htmlFor="profile-skills">SKILLS</label><textarea id="profile-skills" className="editor-textarea" value={skillsText} onChange={(event) => setSkillsText(event.target.value)} rows={4} /><small className="editor-help">Separate skills with commas. You can type and edit naturally; parsing happens when you save.</small></article>
                <article className="info-card"><label className="card-kicker" htmlFor="profile-achievements">AWARDS & ACHIEVEMENTS</label><textarea id="profile-achievements" className="editor-textarea" value={achievementsText} onChange={(event) => setAchievementsText(event.target.value)} rows={4} placeholder="One award, competition win, honor, or recognition per line" /><small className="editor-help">Use this for awards, competition wins, academic honors, and recognitions—not project descriptions.</small></article>
                <article className="info-card"><label className="card-kicker" htmlFor="profile-languages">LANGUAGES</label><textarea id="profile-languages" className="editor-textarea" value={languagesText} onChange={(event) => setLanguagesText(event.target.value)} rows={3} /><small className="editor-help">Separate languages with commas. Parsing happens when you save.</small></article>
                <article className="info-card editor-list-card"><div className="editor-section-heading"><span className="card-kicker">EXPERIENCE</span><button type="button" className="add-row-button" onClick={() => setProfileDraft((current) => current ? { ...current, experience: [...current.experience, { role: "", company: "", location: "", start_date: "", end_date: "", achievements: [], evidence_ids: [] }] } : current)}>＋ Add role</button></div>
                  {profileDraft.experience.map((item, index) => <div className="editor-record" key={`experience-${index}`}><div className="editor-record-heading"><strong>Role {index + 1}</strong><button type="button" className="remove-row-button" onClick={() => setProfileDraft((current) => current ? { ...current, experience: current.experience.filter((_, itemIndex) => itemIndex !== index) } : current)}>Remove</button></div><div className="editor-fields two-column"><label>Job title<input value={item.role} onChange={(event) => updateExperience(index, { role: event.target.value })} /></label><label>Company<input value={item.company} onChange={(event) => updateExperience(index, { company: event.target.value })} /></label><label>Location<input value={item.location ?? ""} onChange={(event) => updateExperience(index, { location: event.target.value })} /></label><label>Start date<input value={item.start_date ?? ""} onChange={(event) => updateExperience(index, { start_date: event.target.value })} /></label><label>End date<input value={item.end_date ?? ""} onChange={(event) => updateExperience(index, { end_date: event.target.value })} /></label></div><label className="editor-label">Achievements <textarea className="editor-textarea" value={item.achievements.join("\n")} onChange={(event) => updateExperience(index, { achievements: event.target.value.split("\n").map((line) => line.trim()).filter(Boolean) })} rows={3} /></label></div>)}
                </article>
                <article className="info-card editor-list-card"><div className="editor-section-heading"><span className="card-kicker">EDUCATION</span><button type="button" className="add-row-button" onClick={() => setProfileDraft((current) => current ? { ...current, education: [...current.education, { qualification: "", institution: "", start_date: "", end_date: "", evidence_ids: [] }] } : current)}>＋ Add education</button></div>
                  {profileDraft.education.map((item, index) => <div className="editor-record" key={`education-${index}`}><div className="editor-record-heading"><strong>Education {index + 1}</strong><button type="button" className="remove-row-button" onClick={() => setProfileDraft((current) => current ? { ...current, education: current.education.filter((_, itemIndex) => itemIndex !== index) } : current)}>Remove</button></div><div className="editor-fields two-column"><label>Qualification<input value={item.qualification} onChange={(event) => updateEducation(index, { qualification: event.target.value })} /></label><label>Institution<input value={item.institution} onChange={(event) => updateEducation(index, { institution: event.target.value })} /></label><label>Start date<input value={item.start_date ?? ""} onChange={(event) => updateEducation(index, { start_date: event.target.value })} /></label><label>End date<input value={item.end_date ?? ""} onChange={(event) => updateEducation(index, { end_date: event.target.value })} /></label></div></div>)}
                </article>
                <article className="info-card editor-list-card"><div className="editor-section-heading"><span className="card-kicker">PROJECTS</span><button type="button" className="add-row-button" onClick={() => setProfileDraft((current) => current ? { ...current, projects: [...current.projects, { name: "", description: "", technologies: [], evidence_ids: [] }] } : current)}>＋ Add project</button></div>
                  {profileDraft.projects.map((item, index) => <div className="editor-record" key={`project-${index}`}><div className="editor-record-heading"><strong>Project {index + 1}</strong><button type="button" className="remove-row-button" onClick={() => setProfileDraft((current) => current ? { ...current, projects: current.projects.filter((_, itemIndex) => itemIndex !== index) } : current)}>Remove</button></div><label className="editor-label">Project name<input value={item.name} onChange={(event) => updateProject(index, { name: event.target.value })} /></label><label className="editor-label">Description<textarea className="editor-textarea" value={item.description} onChange={(event) => updateProject(index, { description: event.target.value })} rows={3} /></label><label className="editor-label">Technologies<input value={item.technologies.join(", ")} onChange={(event) => updateProject(index, { technologies: event.target.value.split(",").map((technology) => technology.trim()).filter(Boolean) })} /></label></div>)}
                </article>
                <article className="info-card editor-list-card"><div className="editor-section-heading"><span className="card-kicker">CUSTOM RESUME SECTIONS</span><button type="button" className="add-row-button" disabled={profileDraft.custom_sections.length >= 10} onClick={() => setProfileDraft((current) => current && current.custom_sections.length < 10 ? { ...current, custom_sections: [...current.custom_sections, { title: "", fields: [] }] } : current)}>＋ Add section</button></div><small className="editor-help">Create any section and define its own fields—for example Date, Score, Award, Role, Organization, or Description. Add only the fields you need; relevant facts may be selected for each vacancy.</small>
                  {profileDraft.custom_sections.map((section, index) => <div className="editor-record" key={`custom-section-${index}`}><div className="editor-record-heading"><strong>Custom section {index + 1}</strong><button type="button" className="remove-row-button" onClick={() => setProfileDraft((current) => current ? { ...current, custom_sections: current.custom_sections.filter((_, sectionIndex) => sectionIndex !== index) } : current)}>Remove section</button></div><label className="editor-label">Section title<input maxLength={80} placeholder="e.g. Competitions" value={section.title} onChange={(event) => updateCustomSection(index, { title: event.target.value })} /></label><div className="editor-section-heading"><strong>Custom fields</strong><button type="button" className="add-row-button" disabled={section.fields.length >= 30} onClick={() => updateCustomSection(index, { fields: [...section.fields, { label: "", value: "" }] })}>＋ Add field</button></div>{section.fields.map((field, fieldIndex) => <div className="editor-record" key={`custom-field-${fieldIndex}`}><div className="editor-record-heading"><strong>Field {fieldIndex + 1}</strong><button type="button" className="remove-row-button" onClick={() => updateCustomSection(index, { fields: section.fields.filter((_, currentIndex) => currentIndex !== fieldIndex) })}>Remove field</button></div><div className="editor-fields two-column"><label>Field label<input maxLength={80} placeholder="e.g. Date, Score, Organization" value={field.label} onChange={(event) => updateCustomSection(index, { fields: section.fields.map((currentField, currentIndex) => currentIndex === fieldIndex ? { ...currentField, label: event.target.value } : currentField) })} /></label><label>Value<textarea className="editor-textarea" maxLength={2000} rows={2} placeholder="Enter the relevant detail" value={field.value} onChange={(event) => updateCustomSection(index, { fields: section.fields.map((currentField, currentIndex) => currentIndex === fieldIndex ? { ...currentField, value: event.target.value } : currentField) })} /></label></div></div>)}</div>)}
                </article>
                <article className="info-card editor-list-card"><div className="editor-section-heading"><span className="card-kicker">CERTIFICATES</span><button type="button" className="add-row-button" onClick={() => setProfileDraft((current) => current ? { ...current, certificates: [...current.certificates, { name: "", issuer: "", date: "", evidence_ids: [] }] } : current)}>＋ Add certificate</button></div>
                  {profileDraft.certificates.map((item, index) => <div className="editor-record" key={`certificate-${index}`}><div className="editor-record-heading"><strong>Certificate {index + 1}</strong><button type="button" className="remove-row-button" onClick={() => setProfileDraft((current) => current ? { ...current, certificates: current.certificates.filter((_, itemIndex) => itemIndex !== index) } : current)}>Remove</button></div><div className="editor-fields two-column"><label>Name<input value={typeof item === "string" ? item : item.name} onChange={(event) => updateCertificate(index, { name: event.target.value })} /></label><label>Issuer<input value={typeof item === "string" ? "" : item.issuer ?? ""} onChange={(event) => updateCertificate(index, { issuer: event.target.value })} /></label><label>Date<input value={typeof item === "string" ? "" : item.date ?? ""} onChange={(event) => updateCertificate(index, { date: event.target.value })} /></label></div></div>)}
                </article>
                <article className="info-card editor-list-card"><div className="editor-section-heading"><span className="card-kicker">PUBLICATIONS</span><button type="button" className="add-row-button" onClick={() => setProfileDraft((current) => current ? { ...current, publications: [...current.publications, { title: "", description: "", venue: "", date: "", link: "", evidence_ids: [] }] } : current)}>＋ Add publication</button></div>
                  {profileDraft.publications.map((item, index) => <div className="editor-record" key={`publication-${index}`}><div className="editor-record-heading"><strong>Publication {index + 1}</strong><button type="button" className="remove-row-button" onClick={() => setProfileDraft((current) => current ? { ...current, publications: current.publications.filter((_, itemIndex) => itemIndex !== index) } : current)}>Remove</button></div><div className="editor-fields two-column"><label>Title<input value={item.title} onChange={(event) => updatePublication(index, { title: event.target.value })} /></label><label>Description<input value={item.description} onChange={(event) => updatePublication(index, { description: event.target.value })} /></label><label>Venue<input value={item.venue ?? ""} onChange={(event) => updatePublication(index, { venue: event.target.value })} /></label><label>Date<input value={item.date ?? ""} onChange={(event) => updatePublication(index, { date: event.target.value })} /></label><label>Link<input value={item.link ?? ""} onChange={(event) => updatePublication(index, { link: event.target.value })} /></label></div></div>)}
                </article>
                <article className="info-card editor-list-card"><div className="editor-section-heading"><span className="card-kicker">PROFESSIONAL REFERENCES</span><button type="button" className="add-row-button" disabled={profileDraft.references.length >= 2} onClick={() => setProfileDraft((current) => current && current.references.length < 2 ? { ...current, references: [...current.references, { name: "", title: "", organization: "", relationship: "", email: "", phone: "", is_non_relative: false, permission_confirmed: false }] } : current)}>＋ Add reference</button></div><small className="editor-help">References are optional. Only complete references that you confirm are non-relatives and have given permission will appear in the resume. Please get permission before sharing their contact information.</small>
                  {profileDraft.references.map((reference, index) => <div className="editor-record" key={`reference-${index}`}><div className="editor-record-heading"><strong>Referee {index + 1}</strong><button type="button" className="remove-row-button" onClick={() => setProfileDraft((current) => current ? { ...current, references: current.references.filter((_, itemIndex) => itemIndex !== index) } : current)}>Remove</button></div><div className="editor-fields two-column"><label>Full name<input value={reference.name} onChange={(event) => updateReference(index, { name: event.target.value })} /></label><label>Job title<input value={reference.title} onChange={(event) => updateReference(index, { title: event.target.value })} /></label><label>Organization<input value={reference.organization} onChange={(event) => updateReference(index, { organization: event.target.value })} /></label><label>Professional relationship<input placeholder="e.g. former supervisor" value={reference.relationship} onChange={(event) => updateReference(index, { relationship: event.target.value })} /></label><label>Email<input type="email" value={reference.email} onChange={(event) => updateReference(index, { email: event.target.value })} /></label><label>Phone<input value={reference.phone} onChange={(event) => updateReference(index, { phone: event.target.value })} /></label></div><label className="reference-consent"><input type="checkbox" checked={reference.is_non_relative} onChange={(event) => updateReference(index, { is_non_relative: event.target.checked })} /> I confirm this person is not a relative.</label><label className="reference-consent"><input type="checkbox" checked={reference.permission_confirmed} onChange={(event) => updateReference(index, { permission_confirmed: event.target.checked })} /> I have permission to share this person’s details as a reference.</label></div>)}
                </article>
              </form> : <div className="profile-grid">
                <article className="info-card profile-identity"><span className="card-kicker">PERSONAL DETAILS</span><h3>{profile.personal?.name || "Name not found"}</h3><p>{profile.personal?.email || "No email extracted"}</p><p>{profile.personal?.phone || "No phone extracted"}</p><p>{profile.personal?.location || "Location not provided"}</p></article>
                <article className="info-card profile-summary"><span className="card-kicker">PROFESSIONAL SUMMARY</span><p>{profile.summary || "No summary found in uploaded documents."}</p></article>
                <article className="info-card"><span className="card-kicker">SKILLS <b>{skillCount}</b></span>{profile.skill_categories.length ? profile.skill_categories.map((category, index) => <div className="profile-entry" key={`${category.category}-${index}`}><strong>{category.category}</strong><div className="tag-list">{category.skills.map((skill) => <span className="tag" key={`${category.category}-${skill}`}>{skill}</span>)}</div></div>) : <div className="tag-list">{profile.skills.length ? profile.skills.map((skill) => <span className="tag" key={skill}>{skill}</span>) : <span className="muted-copy">No skills extracted</span>}</div>}</article>
                <article className="info-card"><span className="card-kicker">EXPERIENCE <b>{experienceCount}</b></span>{profile.experience.length ? profile.experience.map((item, index) => <div className="profile-entry" key={`${item.company}-${index}`}><strong>{item.role}</strong><span>{item.company} · {[item.start_date, item.end_date].filter(Boolean).join(" – ") || "Dates not specified"}</span></div>) : <span className="muted-copy">No experience extracted</span>}</article>
                <article className="info-card"><span className="card-kicker">AWARDS & ACHIEVEMENTS</span>{profile.achievements.length ? profile.achievements.map((item, index) => { const achievement = splitAchievement(item); return <div className="profile-entry" key={`profile-achievement-${index}`}><strong>{achievement.title}</strong>{achievement.details ? <span>{achievement.details}</span> : null}</div>; }) : <span className="muted-copy">No awards or achievements extracted</span>}</article>
                {profile.custom_sections.map((section, index) => { const primaryIndex = primaryCustomFieldIndex(section.fields); const primaryField = section.fields[primaryIndex]; const details = section.fields.filter((field, fieldIndex) => fieldIndex !== primaryIndex && field.value.trim()); return <article className="info-card" key={`custom-section-${index}`}><span className="card-kicker">{section.title}</span>{primaryField ? <div className="profile-entry"><strong>{primaryField.value}</strong>{details.length ? <span>{details.map((field) => `${field.label ? `${field.label}: ` : ""}${field.value}`).join(" · ")}</span> : null}</div> : <span className="muted-copy">No fields</span>}</article>; })}
                <article className="info-card"><span className="card-kicker">EDUCATION</span>{profile.education.length ? profile.education.map((item, index) => <div className="profile-entry" key={`${item.institution}-${index}`}><strong>{item.qualification}</strong><span>{item.institution}</span></div>) : <span className="muted-copy">No education extracted</span>}</article>
                <article className="info-card"><span className="card-kicker">PROJECTS & CERTIFICATES</span>{profile.projects.map((project) => <div className="profile-entry" key={project.name}><strong>{project.name}</strong><span>{project.description}</span></div>)}{profile.certificates.map((cert, index) => <div className="profile-entry" key={`${cert.name}-${index}`}><strong>{cert.name}</strong><span>{[cert.issuer, cert.date].filter(Boolean).join(" · ") || "Certificate"}</span></div>)}{!profile.projects.length && !profile.certificates.length && <span className="muted-copy">No projects or certificates extracted</span>}</article>
                <article className="info-card"><span className="card-kicker">PUBLICATIONS</span>{profile.publications.length ? profile.publications.map((pub, index) => <div className="profile-entry" key={`publication-${index}`}><strong>{pub.title}</strong><span>{[pub.venue, pub.date].filter(Boolean).join(" · ")}</span></div>) : <span className="muted-copy">No publications extracted</span>}</article>
                <article className="info-card"><span className="card-kicker">PROFESSIONAL REFERENCES <b>{profile.references.length}</b></span>{profile.references.length ? profile.references.map((reference, index) => <div className="profile-entry" key={`saved-reference-${index}`}><strong>{reference.name || `Referee ${index + 1}`}</strong><span>{[reference.title, reference.organization, reference.relationship, reference.email, reference.phone].filter(Boolean).join(" · ")}</span><span>{reference.is_non_relative ? "Confirmed non-relative" : "Non-relative confirmation needed"} · {reference.permission_confirmed ? "Permission confirmed" : "Permission not confirmed"}</span></div>) : <span className="muted-copy">No references were extracted. Add them in Edit profile if you want to include them.</span>}</article>
              </div>}
            </>}
          </section>
        }

        {tab === "tailor" && 
        <section className="content-view tailor-view">
          <div className="section-heading"><div><span className="eyebrow">Step 2 · Match and write</span><h2>Tailor your application</h2><p>Paste a job posting. JobPilot analyzes its requirements, retrieves matching evidence, and drafts a structured document.</p></div><div className="step-pill">{profileVerified ? "Profile ready" : "Profile confirmation required"}</div></div>
          <form className="job-form" onSubmit={analyzeJob}>
            <label htmlFor="job-posting">Job posting</label>
            <textarea id="job-posting" value={jobText} onChange={(event) => { jobTextRef.current = event.target.value; setJobText(event.target.value); setJobAnalysis(null); setGenerated(null); }} placeholder="Paste the full job description here — role, requirements, responsibilities, and qualifications…" rows={9} />
            <div className="job-form-footer"><span>{jobText.length.toLocaleString()} characters · paste text for this RAG prototype</span><button type="submit" className="secondary-button" disabled={!jobText.trim() || working}>{working ? "Working…" : "Analyze job"}</button></div>
          </form>
          {jobAnalysis && <div className="info-card analysis-card"><div className="analysis-heading"><div><span className="card-kicker">JOB ANALYSIS</span><h3>{jobAnalysis.title || "Role not detected"}{jobAnalysis.company ? ` · ${jobAnalysis.company}` : ""}</h3><p>{[jobAnalysis.location, jobAnalysis.work_mode].filter(Boolean).join(" · ") || "Location/work mode not specified"}</p></div><span className="analysis-check">✓ Analyzed</span></div>
            <div className="analysis-columns"><div><strong>Required skills</strong><div className="tag-list">{jobAnalysis.required_skills.length ? jobAnalysis.required_skills.map((skill) => <span className="tag" key={skill}>{skill}</span>) : <span className="muted-copy">None listed</span>}</div></div><div><strong>Preferred skills</strong><div className="tag-list">{jobAnalysis.preferred_skills.length ? jobAnalysis.preferred_skills.map((skill) => <span className="tag subtle" key={skill}>{skill}</span>) : <span className="muted-copy">None listed</span>}</div></div></div>
            {jobAnalysis.responsibilities.length > 0 && <div className="responsibilities"><strong>Responsibilities</strong><ul>{jobAnalysis.responsibilities.slice(0, 5).map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul></div>}
          </div>}
          <div className="generate-card"><div><span className="card-kicker">DOCUMENT DRAFT</span><h3>Choose what to create</h3><p>Review the content, choose a layout, then download an editable DOCX file.</p></div><div className="generate-controls"><select aria-label="Document type" value={documentType} onChange={(event) => setDocumentType(event.target.value as "resume" | "cover_letter")}><option value="resume">Tailored resume</option><option value="cover_letter">Cover letter</option></select><button className="primary-button" type="button" onClick={() => void generateDocument()} disabled={!jobText.trim() || working || !profileVerified}>{working ? "Generating…" : "Generate draft"}</button></div><label className="template-picker">Document style<select aria-label="Document style" value={templateName} onChange={(event) => setTemplateName(event.target.value as "match" | "classic" | "modern")}><option value="match">Match latest CV (default)</option><option value="classic">Classic ATS</option><option value="modern">Modern</option></select></label>{!profileVerified && <small className="form-hint">Extract and confirm your candidate profile first.</small>}</div>
          {generated && <div className="generated-card"><div className="generated-heading"><div><span className="eyebrow">Generated draft · #{generated.id}</span><h3>{formatLabel(generated.document_type)}</h3></div><span className={`review-badge ${generated.verification.status === "citation_complete" ? "complete" : "needs-review"}`}>{generated.verification.status === "citation_complete" ? "Citations present" : "Review required"}</span></div><p className="verification-note">Citation IDs are checked, but semantic support is not verified automatically. Review every claim against your source documents before using this draft.</p>{generated.verification.errors.length > 0 && <ul className="verification-errors">{generated.verification.errors.map((item) => <li key={item}>{item}</li>)}</ul>}{isResumePreview(generated.document) ? <ResumePagesPreview document={generated.document} formatProfile={generated.formatting_profile} template={templateName} /> : <div className="document-preview"><article className="letter-paper"><header className="resume-paper-header"><h2>{generated.document.personal?.name || "Candidate Name"}</h2><p>{[generated.document.personal?.email, generated.document.personal?.phone, generated.document.personal?.location, generated.document.personal?.linkedin, generated.document.personal?.portfolio].filter(Boolean).join(" · ")}</p></header>{generated.document.opening && <p>{generated.document.opening}</p>}{generated.document.body?.map((paragraph, index) => <p key={`letter-paragraph-${index}`}>{paragraph.text}</p>)}{generated.document.closing && <p>{generated.document.closing}</p>}</article></div>}
            <div className="generated-actions"><button className="primary-button" type="button" onClick={() => void downloadGeneratedDocument("docx")} disabled={downloading}>{downloadingFormat === "docx" ? "Preparing DOCX…" : `Download ${templateName === "match" ? "Latest CV style" : templateName === "classic" ? "Classic ATS" : "Modern"} DOCX`}</button><button className="secondary-button" type="button" onClick={() => void downloadGeneratedDocument("pdf")} disabled={downloading}>{downloadingFormat === "pdf" ? "Preparing PDF…" : "Download PDF"}</button></div>
            <div className="evidence-footer"><strong>Evidence chunks:</strong> {generated.verification.cited_evidence_ids.length ? generated.verification.cited_evidence_ids.map((id) => `E${id}`).join(", ") : "none cited"}</div></div>}
        </section>}
      </section>
    </main>
  );
}
