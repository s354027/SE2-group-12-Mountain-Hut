# Technical Debt Management Strategy – Sprint 4

This document describes how our team managed Technical Debt (TD) during Sprint 4. It builds on the strategy defined in Sprint 3: the code quality checks and the internal organization stay the same, while this sprint focused on paying back most of the remaining debt.

---

## 1. Code quality checks within sprint activities

Unchanged from Sprint 3:

- **Tool:** we use **SonarCloud**, connected to our GitHub repository.
- **When the analysis runs:** SonarCloud automatically analyses the code on **every push and every pull request**, so quality is checked continuously during the sprint.
- **Quality Gate as a merge requirement:** a pull request can be merged **only if it passes the SonarCloud Quality Gate**. In particular, the *new code* must not introduce:
  - new bugs;
  - new vulnerabilities;
  - serious (high-severity) code smells.

---

## 2. How we paid back TD in Sprint 4

### 2.1 Starting point

In Sprint 3 we fixed all the issues that made the conditions of the SonarCloud Quality Gate fail, so the project started Sprint 4 with a **passing Quality Gate**. The remaining debt consisted of issues that did not block merges but still affected the quality and maintainability of the code.

### 2.2 Goal of this sprint

In Sprint 4 our goal was to **fix most of the remaining SonarCloud issues**, reducing the overall technical debt of the project instead of only keeping new code clean.

### 2.3 Prioritization: same cost/benefit strategy

To decide the order in which to fix the issues, we kept the **cost/benefit strategy** defined in Sprint 3. We fixed first the debt with:

- **low principal**, meaning little effort is needed to fix it;
- **high interest**, meaning high impact: it slows down development or increases the risk of bugs.

We map these concepts to SonarCloud data as follows:

| TD concept | SonarCloud indicator |
|---|---|
| **Principal** (cost of fixing) | **Remediation time** (estimated effort) |
| **Interest** (impact) | **Severity** (Blocker, Critical, Major, Minor, Info) and **type** (Bug, Vulnerability, Code Smell) |

---

## 3. Internal organization

Unchanged from Sprint 3:

- Every team member works on their own changes and opens a **pull request** to integrate them.
- Each pull request is analysed by SonarCloud, and it can be merged **only if it passes the Quality Gate**, meaning it adds no new vulnerabilities and no serious code smells to the new code.
- If the Quality Gate fails, the author of the pull request fixes the reported issues before the merge.

This way, new code does not add new technical debt.
