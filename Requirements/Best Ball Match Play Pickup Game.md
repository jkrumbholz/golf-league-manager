# **New Pickup Game Format: Best Ball (Match Play)**

## **1\. Overview**

Add a new format to Pickup Games called **Best Ball (Match Play)**.

This is a hole-by-hole match-play format where two teams compete against each other. The objective is to win the most holes, not to accumulate the lowest total number of strokes.

Supported team configurations:

* **2 vs. 2:** Two players on each team. Each player plays their own ball. The lowest net score from each team is used to determine the winner of the hole.  
* **2 vs. 1:** Two players on one team compete against one player on the opposing team. The two-player team uses its best net score, while the single player uses their own net score.

The match can end before all scheduled holes are completed if one team has an insurmountable lead.

This is a Pickup Game format, not a league event. It should follow the existing Pickup Games architecture and conventions.

## **2\. Match Scoring Rules**

### **2.1 Determining the Winner of Each Hole**

Each player plays their own ball and records their gross score.

For each hole:

1. Calculate each player's net score using the existing handicap calculation logic.  
2. Identify the lowest net score for each team.  
3. Compare the two teams' lowest net scores.  
4. Award the hole to the team with the lower net score.

Examples:

| Team 1 | Team 2 | Result |
| ----- | ----- | ----- |
| 4, 5 | 5, 6 | Team 1 wins |
| 5, 6 | 4, 5 | Team 2 wins |
| 4, 5 | 4, 6 | Tie |
| 5, 5 | 6, 7 | Team 1 wins |

All comparisons must use net scores, not gross scores.

### **2.2 Halved Holes**

If both teams have the same best net score on a hole, the hole is halved (tied).

* Neither team receives a win.  
* The match position does not change.  
* The hole should be identified as tied in the scorecard/match history.  
* Do not award a win to either team simply because one player had a lower gross score.

### **2.3 Match Position**

Maintain three running values:

* Holes won by Team 1\.  
* Holes won by Team 2\.  
* Holes halved.

Calculate the match position based on the difference between holes won.

Examples:

| Team 1 wins | Team 2 wins | Display |
| ----- | ----- | ----- |
| 3 | 1 | Team 1: 2 UP |
| 2 | 2 | A/S |
| 1 | 4 | Team 2: 3 UP |
| 5 | 0 | Team 1: 5 UP |

Use traditional match-play terminology:

* `1 UP`, `2 UP`, etc. for the leading team.  
* `A/S` when the match is tied.  
* Do not display a score to par or cumulative stroke totals as the match result.

### **2.4 Early Match Completion**

A match ends when the trailing team can no longer catch up with the remaining holes.

Formula:

`Remaining Holes = Total Scheduled Holes - Holes Completed`

A team wins when:

`Absolute Lead > Remaining Holes`

Examples for a nine-hole match:

| Match Position | Holes Remaining | Result |
| ----- | ----- | ----- |
| 5 UP | 4 | Match over: 5 & 4 |
| 4 UP | 4 | Match continues |
| 5 UP | 3 | Match over: 5 & 3 |
| 3 UP | 2 | Match over: 3 & 2 |
| 1 UP | 0 | Match over: 1 UP |

The final result should use traditional match-play notation when the match ends early:

* `5 & 4`  
* `4 & 3`  
* `3 & 2`  
* `2 & 1`

If the match finishes all scheduled holes, display the final lead, such as `2 UP` or `A/S`.

### **2.5 Continuing to Play After the Match Is Decided**

The match can be decided before the round is finished.

However, players may still want to finish playing the remaining holes.

Requirements:

* Mark the match as complete once the winner is mathematically determined.  
* Allow players to continue entering scores for the remaining scheduled holes.  
* Continue displaying gross scores and handicap dots.  
* Do not change the official match result based on scores entered after the match has been decided.  
* Identify holes played after the match was decided as non-match holes.  
* The original match result must remain intact.

This avoids forcing players to stop playing simply because the match is over.

## **3\. Handicap Calculations — 100% Allowance**

Use a 100% handicap allowance for both 2v2 and 2v1 match configurations.

1. Determine each player's unrounded Course Handicap.  
2. Identify the lowest Course Handicap among all participating players.  
3. The lowest-handicap player plays off zero.  
4. Every other player receives 100% of the difference between their unrounded Course Handicap and the lowest player's unrounded Course Handicap.  
5. Round the resulting Playing Handicap to the nearest whole number, with .5 rounded upwards.  
6. Allocate strokes using the existing hole handicap/stroke index logic.

**Example:**

| Player | Course Handicap | Playing Handicap |
| ----- | ----- | ----- |
| A | 5 | 0 |
| B | 12 | 7 |
| C | 15 | 10 |
| D | 20 | 15 |

The same calculation applies to 2v1, using all three participating players.

Important:

* Use unrounded Course Handicaps when calculating differences.  
* Do not apply an additional handicap reduction based on team size.  
* Preserve existing plus-handicap handling.  
* The lowest handicap player always plays off zero.  
* Apply handicap strokes independently to each player's score before determining the team's best ball.

This is a fixed 100% application rule, not a configurable percentage.

## **4\. Scorecard UI Changes**

Update the existing pickup-game scorecard to support match-play results.

### **4.1 Player Score Display**

Continue displaying the existing scorecard information:

* Player names.  
* Gross scores.  
* Handicap dots / plus indicators.  
* Existing hole numbers and par information.  
* Existing score entry functionality.

Do not remove or change the existing score-entry behavior.

### **4.2 Winning Hole Highlight**

Add a green highlight to the score box belonging to the player or players whose net score produced the winning team's best ball.

Rules:

* The player whose net score wins the hole gets a green score box.  
* If both players on the winning team have the same lowest net score, highlight both score boxes.  
* Do not highlight the losing team's score boxes.  
* Do not highlight either team when the hole is halved.  
* Continue showing handicap dots even when a score box is highlighted.

Important: The green highlight represents the winning ball, not necessarily the lowest gross score.

Example:

Team 1:

* Player A: Gross 5, receives 1 stroke, Net 4\.  
* Player B: Gross 4, receives 0 strokes, Net 4\.

Team 2:

* Player C: Gross 5, receives 0 strokes, Net 5\.  
* Player D: Gross 6, receives 1 stroke, Net 5\.

Team 1 wins the hole. Both Player A and Player B score boxes should be highlighted green because both produced the team's winning net score.

### **4.3 Hole Result Indicators**

Consider adding a small visual indicator for the overall hole result.

Suggested indicators:

* Team 1 win: green indicator.  
* Team 2 win: green indicator on Team 2's side.  
* Halved hole: neutral indicator.

This should be subtle and should not compete visually with the scorecard.

## **5\. Main Leaderboard UI**

The main leaderboard must be different from the existing stroke-play leaderboard.

Do not display:

* Score to par.  
* Total strokes as the primary ranking.  
* Traditional stroke-play rankings.

Instead, display the two competing teams and their current match position.

### **5.1 Leaderboard Layout**

Display two team sections.

Each section should include:

* Team name or player names.  
* Player profile pictures when available, using existing profile image conventions.  
* Current match position.

Example:

**Team 1**

* Player A  
* Player B

\<badge color="success"\>2 UP\</badge\>

**Team 2**

* Player C  
* Player D

The opposing team should show its corresponding position or remain neutral.

When the match is tied, show `A/S` for both teams.

For the 2v1 format, display the single player as the opposing team.

### **5.2 Match Status**

The leaderboard should communicate whether the match is:

* In progress.  
* All Square.  
* Won by Team 1\.  
* Won by Team 2\.

When completed, display the final match result prominently.

Examples:

* `Team 1 wins 5 & 4`  
* `Team 2 wins 2 UP`  
* `Match halved - A/S`

The winner should be visually emphasized.

## **6\. Match Progress / Hole History**

The application should retain enough information to reconstruct the match.

For each hole, track:

* Hole number.  
* Each player's gross score.  
* Each player's net score.  
* Each team's best net score.  
* Hole result (Team 1 win, Team 2 win, halved, or not played).  
* Whether the hole was played after the match was decided.

This should allow the application to recalculate the match accurately if a player edits a previously entered score.

A simple match-progress indicator would also be useful, such as:

`Team 1: 3 | Team 2: 1 | Halved: 2`

The visual treatment should fit the existing scorecard and leaderboard design.

## **7\. Data Model / Backend Requirements**

Inspect the existing Pickup Games data structures before implementing changes.

Extend the existing architecture where practical. Avoid creating a completely separate game infrastructure.

The format must persist enough information to support:

* Match configuration.  
* Team assignments.  
* Player handicaps and calculated Playing Handicaps.  
* Individual hole scores.  
* Hole-by-hole match results.  
* Match completion status.  
* Final match result.

Suggested logical fields:

**Game**

* format \= `BEST_BALL_MATCH_PLAY`  
* totalHoles  
* matchStatus  
* winningTeamId (nullable)  
* finalResult (nullable)

**Match State**

* team1HolesWon  
* team2HolesWon  
* holesHalved  
* holesCompleted  
* holesRemaining  
* currentLead  
* matchComplete

**Hole Result**

* holeNumber  
* team1BestNetScore  
* team2BestNetScore  
* result  
* isPostMatch

These are logical requirements, not mandatory database column names. Follow existing naming conventions and data model patterns.

Do not persist redundant calculated values if the existing architecture calculates them reliably. However, preserve the final result and enough historical data to reconstruct it.

## **8\. Score Editing and Recalculation**

This is particularly important.

If a player changes a score on a previously completed hole:

1. Recalculate that player's net score.  
2. Recalculate both teams' best net scores.  
3. Recalculate the result of the affected hole.  
4. Recalculate the entire match progression in hole order.  
5. Reevaluate whether and when the match was decided.  
6. Update the leaderboard and scorecard.  
7. Update the final result if necessary.

Do not simply adjust the current hole-win counter.

The match must always be derived from the actual hole results in their playing order.

If an earlier score edit causes the match to no longer be decided, later holes that were previously considered post-match must be reevaluated as part of the match.

## **9\. Edge Cases**

Handle the following situations:

* A hole is tied.  
* Both players on a team have identical net scores.  
* A player receives multiple handicap strokes on a hole.  
* A player has a plus handicap.  
* A score is edited after the hole has been completed.  
* A score is edited after the match has been decided.  
* The match is tied after all scheduled holes.  
* A player has not entered a score yet.  
* One player has entered a score while their partner has not.  
* The match is decided before all scheduled holes are completed.  
* The match is completed but players continue entering scores.  
* A 2v1 game has only three players.  
* A game is configured for nine or eighteen holes.

Do not award a hole until all required scores for that hole have been entered.

For 2v2, all four scores must be available before determining the hole result.

For 2v1, all three scores must be available.

A missing score must never be interpreted as zero.

## **10\. Match Completion Examples**

For a nine-hole match:

| Hole | Result | Match Position |
| ----- | ----- | ----- |
| 1 | Team 1 | 1 UP |
| 2 | Team 2 | A/S |
| 3 | Team 1 | 1 UP |
| 4 | Team 1 | 2 UP |
| 5 | Halved | 2 UP |
| 6 | Team 1 | 3 UP |
| 7 | Team 1 | 4 UP |
| 8 | Team 1 | 5 UP |
| 9 | Not required | Match over |

At the end of hole 8, Team 1 wins the match 5 & 1 because Team 2 cannot catch up with one hole remaining.

Note: In this example, the match would actually have been decided at the end of hole 8, with the final result of 5 & 1\.

## **11\. Integration Requirements**

Before making changes:

1. Inspect the existing Pickup Games implementation.  
2. Identify how game formats are registered and selected.  
3. Identify how teams and player assignments are represented.  
4. Identify the existing handicap calculation and stroke allocation services.  
5. Identify how individual hole scores are stored.  
6. Identify how the scorecard and leaderboard are rendered.  
7. Identify how live updates and score edits are handled.

Reuse existing components and services wherever possible.

Do not break or alter existing pickup-game formats.

Do not modify league scoring functionality.

The new format should be selectable when creating a new Pickup Game and should follow existing game creation workflows.

Ensure the implementation works on both desktop and mobile layouts.

## **12\. Acceptance Criteria**

The implementation is complete when all of the following work:

* Best Ball (Match Play) appears in the Pickup Games format selection.  
* Supports 2v2.  
* Supports 2v1.  
* Uses each team's lowest individual net score on each hole.  
* Correctly handles handicap strokes and plus handicaps.  
* Correctly identifies winning and halved holes.  
* Maintains a running match position.  
* Displays A/S when tied.  
* Displays UP terminology when a team leads.  
* Automatically determines when a match is mathematically over.  
* Displays traditional match results such as 5 & 4\.  
* Allows players to continue entering scores after the match ends.  
* Highlights the winning player's score box in green.  
* Highlights both score boxes when both teammates produce the same winning net score.  
* Does not highlight scores on halved holes.  
* Removes score-to-par from the main leaderboard.  
* Displays both teams and their match positions on the leaderboard.  
* Correctly recalculates match results when historical scores are edited.  
* Handles incomplete score entry without prematurely awarding holes.  
* Does not affect any existing game formats or league functionality.

## **13\. Testing Scenarios**

Create automated unit tests for the match-scoring logic, including:

**Scenario A: Basic 2v2**

* Team 1 wins holes 1, 2, and 3\.  
* Team 2 wins holes 4 and 5\.  
* Expected position after hole 5: Team 1 is 1 UP.

**Scenario B: Halved Holes**

* Both teams produce identical best net scores.  
* Expected result: Hole halved, match position unchanged.

**Scenario C: Early Match Completion**

* Nine-hole match.  
* Team 1 wins the first five holes.  
* Expected: Match immediately ends 5 & 4\.

**Scenario D: Match Goes the Distance**

* Team 1 wins four holes.  
* Team 2 wins three holes.  
* Two holes are halved.  
* Expected: Team 1 wins 1 UP.

**Scenario E: 2v1**

* Team 1 has two players.  
* Team 2 has one player.  
* Team 1's best net score beats Team 2's net score.  
* Expected: Team 1 wins the hole.

**Scenario F: Handicap Changes the Winner**

* Team 1 has a gross score of 5 and receives one stroke.  
* Team 2 has a gross score of 4 and receives zero strokes.  
* Expected: Hole is halved because both have a net score of 4\.

**Scenario G: Score Editing**

* Team 1 initially wins a hole.  
* Change a score so Team 2 wins instead.  
* Expected: Entire match progression recalculates correctly.

**Scenario H: Post-Match Scoring**

* Team 1 wins the match early.  
* Players continue entering scores.  
* Expected: Additional scores do not change the official match result.

**Scenario I: Plus Handicap**

* Include a player with a plus handicap.  
* Verify that strokes are allocated using the existing plus-handicap rules and that the correct net score determines the winning ball.

---

## **14\. Implementation Priority**

Implement in this order:

1. Match-play scoring engine and unit tests.  
2. Handicap integration.  
3. Match state and persistence.  
4. Scorecard green winning-score highlights.  
5. Match-play leaderboard.  
6. Early match completion and post-match scoring.  
7. Score editing and recalculation.  
8. Mobile/desktop validation.

**Important architectural instruction:** Keep the match-play scoring engine separate from the visual components. The scorecard and leaderboard should consume a common, authoritative match-state calculation. This prevents the two interfaces from displaying different match results.

