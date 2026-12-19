TEMPLATE FOR RETROSPECTIVE (Team 12)
=====================================

The retrospective should include _at least_ the following
sections:

- [process measures](#process-measures)
- [quality measures](#quality-measures)
- [general assessment](#assessment)

## PROCESS MEASURES 

### Macro statistics

- Number of stories committed vs done : 7 vs 7
- Total points committed vs done : 23 vs 23
- Nr of hours planned vs spent (as a team) :  estimated vs  spent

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
| _#0_   |    21    |    -   |    28h 10m      |              |
| _#12_   |    5    |    2    |     5h 40m       |      6h 53m        |
| _#13_   |     8    |    5    |     13h       |     12h 44m         |
| _#14_   |     5    |    2    |     4h 30m       |       4h 13m       |
| _#15_   |     5    |    1   |      3h 15m      |       3h 43m       |
| _#23_   |     6    |    3    |      7h 30m      |       7h 33m       |
| _#24_   |     8    |    8    |      14h      |       13h 12m       |
| _#25_   |    5     |    2    |     5h 15m       |       5h 12m       |
   

> place technical tasks corresponding to story `#0` and leave out story points (not applicable in this case)

- Hours per task <span style="color:red">per person</span> (average, standard deviation): average: , standard deviation: 
- Total task estimation error ratio: sum of total hours estimation / sum of total hours spent -1: 

  
## QUALITY MEASURES 

- Unit Testing:
  - Total hours estimated: 7h 15m
  - Total hours spent: 7h 15m
  - Nr of automated unit test cases:  (Backend:  1435 , Frontend: 769) 
  - Coverage (if available): Backend: 99.6%; Frontend: statements: 99.2%, branches: 94.71%, functions: 99.86%, lines: 99.91%
- Integration testing:
  - Total hours estimated: 6h 45m
  - Total hours spent: 6h 46m
- E2E testing:
  - Total hours estimated: 7h 45m
  - Total hours spent: 8h 18m
- Code review: 
  - Total hours estimated: 5h
  - Total hours spent: 4h 17m
- Technical Debt management: 
  - Strategy adopted (summary): We kept the same strategy as in Sprint 3. SonarCloud analyses the code on every push and pull request, and a pull request can be merged only if it passes the Quality Gate, so new code does not add new technical debt. Since the project started this sprint with a passing Quality Gate, our goal was to fix most of the remaining SonarCloud issues. We fixed them following the same cost/benefit prioritization: first the issues with low remediation time (low principal) and high severity (high interest).
  - Total hours estimated estimated at sprint planning: 5h 50m
  - Total hours spent:  *
  


## ASSESSMENT

- What caused your errors in estimation (if any)? Our estimation errors were small and were mainly caused by some tasks that were slightly overestimated. Using the hours actually spent in the previous sprints as a reference, our estimates were closer to the real effort than in the past, and the remaining differences are limited to a few tasks that required a bit less time than expected.

- What lessons did you learn (both positive and negative) in this sprint? A positive result is that, once again, we did not find any bugs in the application, which confirms that our code review and testing activities work correctly and that our quality-control process is consistent across sprints. On the other hand, since some tasks took less time than estimated, we added new tasks during the sprint so that every team member could reach about 16 hours of spent time. These tasks were dedicated to increasing test coverage. Although they improved the quality of the project, they show that the workload of each member can still be planned better at sprint planning.

- Which improvement goals set in the previous retrospective were you able to achieve? We improved our estimation process: by using the actual hours spent in Sprints 2 and 3 as a reference for similar tasks, our estimates became more accurate and only a few tasks were slightly overestimated. We also reduced our Technical Debt by fixing most of the remaining issues reported by SonarCloud, following the cost/benefit prioritization defined in our TD strategy.
  
- Which ones you were not able to achieve? Why? We were able to achieve both the goals set in the previous retrospective. The only aspect that still needs improvement is the planning of the workload: as in the previous sprint, we had to add some tasks during the sprint to reach about 16 hours per person, because a few tasks took less time than estimated.

- Improvement goals for the next sprint and how to achieve them (technical tasks, team coordination, etc.) For the next sprint, we want to plan the workload of each team member more accurately at sprint planning. We also want to keep the Technical Debt low by continuing to fix the remaining SonarCloud issues and by keeping the Quality Gate passing on all new code.

> Propose one or two

- One thing you are proud of as a Team!! We are proud of how our team works and communicates. Coordination is effective both during the Scrum meetings and through our Telegram group, which allows us to quickly share updates, solve problems and support each other throughout the sprint.
