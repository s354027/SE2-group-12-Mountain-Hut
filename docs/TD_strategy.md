# Technical Debt Management Strategy

This document describes how our team manages Technical Debt (TD): how we include code quality checks in our sprint activities, how we decide which debt to pay back first, and how we organize our work around it.

---

## 1. Code quality checks within sprint activities

- **Tool:** we use **SonarCloud**, connected to our GitHub repository.
- **When the analysis runs:** SonarCloud automatically analyses the code on **every push and every pull request**, so quality is checked continuously during the sprint, not only at the end.
- **Quality Gate as a merge requirement:** a pull request can be merged **only if it passes the SonarCloud Quality Gate**. In particular, the *new code* must not introduce:
  - new bugs;
  - new vulnerabilities;
  - serious (high-severity) code smells.

---

## 2. How we pay back TD

### 2.1 First step: fixing Quality Gate failures

After the first full SonarCloud analysis, our first priority was to **fix all the issues that made the security conditions of the Quality Gate fail**.

### 2.2 Prioritization: cost/benefit ratio

For the remaining issues reported by SonarCloud, we decide what to fix based on the **cost/benefit ratio**. We fix first the debt with:

- **low principal**, meaning little effort is needed to fix it;
- **high interest**, meaning high impact: it slows down development or increases the risk of bugs.

We map these concepts to SonarCloud data as follows:

| TD concept | SonarCloud indicator |
|---|---|
| **Principal** (cost of fixing) | **Remediation time** (estimated effort) |
| **Interest** (impact) | **Severity** (Blocker, Critical, Major, Minor, Info) and **type** (Bug, Vulnerability, Code Smell) |

---

## 3. Internal organization

- Every team member works on their own changes and opens a **pull request** to integrate them.
- Each pull request is analysed by SonarCloud, and it can be merged **only if it passes the Quality Gate**, meaning it adds no new vulnerabilities and no serious code smells to the new code.
- If the Quality Gate fails, the author of the pull request fixes the reported issues before the merge.

This way, new code does not add new technical debt.
