from .embeddings import embed


SEARCH_SQL = """
WITH mine AS (
    SELECT c.id, c.content, c.embedding, c.tsv, c.metadata, d.file_path
    FROM chunks AS c
    JOIN documents AS d ON d.id = c.document_id
    WHERE d.user_id = %(user_id)s
),
by_meaning AS (
    SELECT id, row_number() OVER (ORDER BY embedding <=> %(vector)s::vector) AS rank
    FROM mine
    ORDER BY embedding <=> %(vector)s::vector
    LIMIT 20
),
q AS (
    SELECT replace(plainto_tsquery('english', %(query)s)::text, '&', '|')::tsquery AS tsq
),
by_keyword AS (
    SELECT mine.id, row_number() OVER (ORDER BY ts_rank(mine.tsv, q.tsq) DESC) AS rank
    FROM mine CROSS JOIN q
    WHERE mine.tsv @@ q.tsq
    ORDER BY ts_rank(mine.tsv, q.tsq) DESC
    LIMIT 20
)
SELECT mine.id, mine.content, mine.file_path, mine.metadata
FROM mine
LEFT JOIN by_meaning AS meaning ON meaning.id = mine.id
LEFT JOIN by_keyword AS keyword ON keyword.id = mine.id
WHERE meaning.id IS NOT NULL OR keyword.id IS NOT NULL
ORDER BY coalesce(1.0 / (60 + meaning.rank), 0)
       + coalesce(1.0 / (60 + keyword.rank), 0) DESC
LIMIT %(k)s
"""


def retrieve(conn, user_id: int, query: str, k: int = 6):
    """Return (chunk_id, content, path, metadata) ranked by hybrid search."""
    rows = conn.execute(
        SEARCH_SQL,
        {
            "user_id": user_id,
            "query": query,
            "vector": embed(f"task: search result | query: {query}"),
            "k": k,
        },
    ).fetchall()
    conn.commit()
    return rows


def retrieve_for_job(conn, user_id: int, job, k_per_query: int = 3):
    """Retrieve distinct evidence across key job requirement clusters."""
    queries = [
        f"Role: {job.title}. Responsibilities: {' '.join(job.responsibilities)}"[:1200],
        f"Required skills: {', '.join(job.required_skills)}"[:1200],
        f"Preferred skills: {', '.join(job.preferred_skills)}"[:1200],
        f"Education and experience requirements: {' '.join(job.education)} {job.experience or ''}"[:1200],
        f"Vacancy keywords: {', '.join(job.keywords)}"[:1200],
        "Awards, competition wins, academic honors, recognitions, and achievements",
        "Relevant project implementations, technical achievements, and measurable outcomes",
    ]

    rows = []
    seen = set()

    for query in queries:
        for row in retrieve(conn, user_id, query, k=k_per_query):
            chunk_id, content, source, metadata = row
            if chunk_id not in seen:
                seen.add(chunk_id)
                rows.append(row)

    return rows[:18]