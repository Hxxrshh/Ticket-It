# Event Ticket Booking System

A full-stack event ticket booking application for the Incubyte TDD assessment. The system is intended to let customers discover upcoming events, book and cancel tickets, and let administrators manage events and ticket inventory.

> **Project status:** This workspace currently contains documentation only. The application, infrastructure, tests, screenshots, and deployment described here are planned deliverables, not claims about existing functionality. Update this README as each item is implemented and verified.

## Assessment requirements

- Token-based user registration and login.
- Event discovery and search by name, venue, category, dates, and price.
- Admin-only event creation, editing, deletion, and seat additions.
- Ticket booking and cancellation with inventory consistency.
- A responsive React single-page application.
- Test-driven development, meaningful test results, and transparent AI usage.
- A fresh repository whose first commit is dated after receiving the assessment.

## Recommended technology stack

| Area | Recommendation | Reason |
| --- | --- | --- |
| Web client | React, TypeScript, Vite, Tailwind CSS | Meets the assessment requirements; fast to develop and build. |
| API | Node.js, TypeScript, Express | Meets the allowed backend choices and is straightforward to test and containerize. |
| Database | PostgreSQL | Relational constraints and transactions fit users, events, bookings, and seat inventory. |
| Database access | Prisma ORM and migrations | Productive schema changes and typed queries; keep seat updates transactional. |
| API validation | Zod (or an equivalent schema validator) | Validate request bodies and query parameters at the boundary. |
| Authentication | bcrypt password hashing and short-lived JWT access tokens | Avoid storing passwords in plain text and protect user-specific operations. |
| Backend tests | Vitest or Jest, Supertest, and a real PostgreSQL test database | Exercise business rules and HTTP behavior without relying on an in-memory database. |
| Local development | Docker Compose | Start the API, web app, and PostgreSQL consistently. |
| CI | GitHub Actions | Run checks on each push and pull request. |
| AWS deployment | ECS Fargate + ECR for the API, RDS PostgreSQL, and S3 + CloudFront for the web app | Managed container orchestration, database, and static hosting without managing servers. |

This stack fits the stated React + TypeScript, Node + Express, and PostgreSQL preference. For a one-day assessment, avoid adding Kubernetes, microservices, Redis, or a complex multi-account infrastructure unless they are already familiar and explicitly required. ECS is the recommended orchestration target; Docker Compose is for local development, not production orchestration.

## Documentation

- [Architecture and data model](docs/architecture.md)
- [REST API contract](docs/api.md)
- [Testing and delivery checklist](docs/testing-and-delivery.md)
- [DevOps and AWS deployment plan](docs/devops-and-deployment.md)

## Target repository layout

The paths below are a suggested layout and may differ when the implementation is created.

```text
.
├── apps/
│   ├── api/                 # Express + TypeScript API
│   └── web/                 # React + TypeScript SPA
├── docs/
├── infra/                   # ECS task/service and supporting IaC, if time permits
├── prompts/                 # Original, unedited AI conversation exports
├── docker-compose.yml
└── .github/workflows/       # CI and, optionally, deployment
```

## Local development (target setup)

These are intended commands, not verified commands: the corresponding application files do not exist yet.

1. Install a supported Node.js LTS release, npm, Docker, and Docker Compose.
2. Clone the repository and create local environment files from the examples added with the implementation.
3. Start PostgreSQL with `docker compose up -d db`.
4. Install dependencies with `npm install` from the repository root (or follow the package-manager instructions if the project uses workspaces).
5. Apply database migrations and seed any development-only data using the scripts defined by the API package.
6. Start the API and web application using the scripts defined by their packages.

Never commit `.env` files, JWT signing keys, database passwords, AWS credentials, or other secrets. Use local environment variables for development and AWS Secrets Manager or SSM Parameter Store for deployed secrets.

## Configuration

Document the final names and defaults in `.env.example` files when implementation begins. At minimum, the API will need a PostgreSQL connection string, JWT signing secret, and web-client origin. The web app will need the API base URL. Use separate credentials and keys in every environment; the example file must contain placeholders only.

## Tests and quality gates

The intended pull-request checks are formatting/linting, TypeScript type-checking, backend unit/integration tests, and a production build of both applications. See [Testing and delivery checklist](docs/testing-and-delivery.md). Add the actual test command and a dated test report only after the suite has run.

## Deployment

The proposed AWS deployment is a static React site on S3/CloudFront, an Express API on ECS Fargate behind an Application Load Balancer, and a private RDS PostgreSQL instance. Follow [DevOps and AWS deployment plan](docs/devops-and-deployment.md) for a one-day implementation order, health checks, and cost/security cautions. A live URL is not available yet.

## Screenshots

Add genuine screenshots of the completed application here before submission, for example:

- Event discovery and search
- Event booking flow
- My Bookings and cancellation
- Admin event management

Do not use mockups as evidence of a working application.

## Test report

**Status:** Not run; the application and test suite have not been created in this workspace.

Replace this section with the date, exact commands, test counts, and outcomes after running the real suite. Include failures and their disposition; do not report planned checks as passing.

## My AI Usage

I used GitHub Copilot (Copilot SDK in VS Code) in this conversation to review the supplied assessment requirements, recommend a stack and delivery priorities, and draft the initial project documentation. I will review and validate any AI-assisted implementation and documentation against the assessment, run the tests and deployment checks myself, and correct inaccuracies rather than treating generated output as verified.

The AI-assisted work in this session is the documentation and planning in this repository. For later AI-assisted implementation sessions, update this section to accurately describe the tools and tasks used. Keep the original, unedited conversation exports for every session used on this assessment in the root `prompts/` folder, as required by the assessment; do not substitute summaries for exports. Redact secrets and personal information before submission.

## Submission checklist

- [ ] Start a fresh repository and ensure its first commit is after receiving the assessment.
- [ ] Implement requirements and demonstrate a TDD red-green-refactor history.
- [ ] Run tests and add an honest test report.
- [ ] Add genuine application screenshots.
- [ ] Export every AI conversation used for the assessment to `prompts/` in its original format; redact only permitted sensitive details.
- [ ] Review commit messages and include AI co-author trailers on AI-assisted commits, following the assessment instructions and the tool's correct co-author identity.
- [ ] Verify the repository is public or create and verify a Git bundle.
- [ ] If deployed, test the live application and include its URL.
