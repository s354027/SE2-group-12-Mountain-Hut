TEMPLATE FOR RETROSPECTIVE (Team 12)
=====================================

The retrospective should include _at least_ the following
sections:

- [process measures](#process-measures)
- [quality measures](#quality-measures)
- [general assessment](#assessment)

## PROCESS MEASURES 

### Macro statistics

- Number of stories committed vs done : 6 vs 6
- Total points committed vs done : 23 vs 23
- Nr of hours planned vs spent (as a team) : 85h 50m estimated vs 76h 01m spent

**Remember**  a story is done ONLY if it fits the Definition of Done:
 
- Unit Tests passing
- Code review completed
- Code present on VCS
- End-to-End tests performed

> Please refine your DoD 

- Acceptance criteria are satisfied
- Unit tests are implemented and passing
- Relevant integration and E2E tests are passing
- Code review is completed
- Code is committed and merged into the shared VCS only if it passes the SonarCloud Quality Gate
- The feature is integrated with the current application without blocking defects

### Detailed statistics

| Story  | # Tasks | Points | Hours est. | Hours actual |
|--------|---------|--------|------------|--------------|
| _#0_   |     19    |    -   |     33h 10m       |        29h      |
| _#9_   |    6     |   5     |     8h 30m       |      8h 32m        |
| _#10_   |    6     |   5     |    11h 30m        |       11h 19m       |
| _#11_   |    5     |    3    |      7h      |      4h 55m        |
| _#20_   |    6     |   5    |      12h      |      11h 15m        |
| _#21_   |    5     |   3     |      7h 30m      |      6h 14m        |
| _#22_   |    5     |    2    |      6h 10m      |       4h 46m       |
   

> place technical tasks corresponding to story `#0` and leave out story points (not applicable in this case)

- Hours per task <span style="color:red">per person</span> (average, standard deviation): average: 1h 2m, standard deviation: 37m
- Total task estimation error ratio: sum of total hours estimation / sum of total hours spent -1: +12.91%

  
## QUALITY MEASURES 

- Unit Testing:
  - Total hours estimated: 10h 30m
  - Total hours spent: 9h 38m
  - Nr of automated unit test cases: 1248 (Backend: 681, Frontend: 567)
  - Coverage (if available): Backend: 100%; Frontend: statements: 99.24%, branches: 98.55%, functions: 99.80%, lines: 99.87%
- Integration testing:
  - Total hours estimated: 8h
  - Total hours spent: 7h 17m
- E2E testing:
  - Total hours estimated: 10h
  - Total hours spent: 7h 31m
- Code review: 
  - Total hours estimated: 5h
  - Total hours spent: 4h 58m
- Technical Debt management: 
  - Strategy adopted (summary): We use SonarCloud, connected to our GitHub repository, which analyses the code on every push and pull request. A pull request can be merged only if it passes the Quality Gate, so new code cannot introduce new bugs, vulnerabilities or serious code smells. After the first analysis, we fixed all the issues that made the Quality Gate fail. The remaining issues are prioritized by cost/benefit: we fix first those with low remediation time (low principal) and high severity (high interest).
  - Total hours estimated estimated at sprint planning: 4h 25m
  - Total hours spent: 3h 44m
  


## ASSESSMENT

- What caused your errors in estimation (if any)? Our estimation errors were mainly caused by some backend and testing tasks that were overestimated. Thanks to the experience gained in the previous sprints and to the now well-established architecture of the project, these activities required less time than we expected. In addition, now that the project is well underway, we realized that the story points assigned to some user stories did not properly reflect their actual complexity, so we revised them during this sprint.

- What lessons did you learn (both positive and negative) in this sprint? A positive result is that we did not find any bugs in the application, which shows that our code review and testing activities worked correctly and that the quality-control process is now well consolidated. On the other hand, since several tasks took less time than estimated, we had to add new tasks during the sprint so that every team member could reach 16 hours of spent time. These tasks were dedicated to increasing test coverage and to writing documentation for the Mountain Hut project. This taught us that we should plan the workload more accurately at sprint planning, so that the available hours are filled from the start.

- Which improvement goals set in the previous retrospective were you able to achieve? We reviewed our story-point estimates: after a better understanding of the project, we updated the story points of some user stories so that they better represent their real complexity. We were also able to increase the number of completed story points, going from 13 in the previous sprint to 23 in this one, while keeping the product stable.
  
- Which ones you were not able to achieve? Why? We were only partially able to improve our estimation process. Although we tried to take into account the experience gained in the previous sprints, backend and testing tasks were still overestimated, because the team became faster than we expected in completing these activities.

- Improvement goals for the next sprint and how to achieve them (technical tasks, team coordination, etc.) For the next sprint, we want to further improve our estimation of backend and testing tasks by using the actual hours spent in sprints 2 and 3 as a reference when estimating similar tasks. We also want to reduce our Technical Debt by fixing further issues reported by SonarCloud, following the cost/benefit prioritization defined in our TD strategy.

> Propose one or two

- One thing you are proud of as a Team!! We are proud of how our team works and communicates. Coordination is effective both during the Scrum meetings and through our Telegram group, which allows us to quickly share updates, solve problems and help each other throughout the sprint.
