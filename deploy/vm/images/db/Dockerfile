# PostgreSQL 17 with pgvector, with Debian's security fixes applied at every build (security review 2026-12, trivy scan).
# Pinned to Debian 12 (bookworm): the plain pg17 tag moved to Debian 13 in December 2026, whose glibc 2.41 sorts text
# differently from the 2.36 the data was created with. Moving to Debian 13 is a planned step (OPERATIONS.md: REINDEX
# DATABASE, then ALTER DATABASE ... REFRESH COLLATION VERSION), never a side effect of a rebuild.
FROM pgvector/pgvector:pg17-bookworm
RUN apt-get update && apt-get upgrade -y --no-install-recommends && rm -rf /var/lib/apt/lists/*
