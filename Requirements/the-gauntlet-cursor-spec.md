# The Gauntlet --- Pickup Game Specification

## 1. Overview

**The Gauntlet** is a four-player, 18-hole pickup game played
independently of the golf league.

At the start of the round, one player is designated as the **Gauntlet
Runner**. The other three players are the **Challengers**. The Runner
must defeat each Challenger twice in individual hole-by-hole, net-score
matchups to complete the Gauntlet.

The game ends immediately when the Runner records all six required
victories, or unsuccessfully after the 18th hole if the Runner has not
completed the challenge.

This game is not associated with league events, league standings, season
points, or league results.

## 2. Players and roles

-   Exactly four players participate.
-   One player is selected/designated as the **Runner** before play
    begins.
-   The remaining three players are the **Challengers**.
-   The three Challengers are assigned a fixed order before the round
    begins.
-   The Runner faces Challengers in that order, repeating the same order
    for the second pass.

Example: 1. Runner vs. Mike 2. Runner vs. Steve 3. Runner vs. Dave 4.
Runner vs. Mike 5. Runner vs. Steve 6. Runner vs. Dave

The Runner must earn one victory against each Challenger in the first
pass, then one additional victory against each Challenger in the second
pass.

## 3. Matchup and scoring rules

-   Each matchup is evaluated one hole at a time.
-   Compare the Runner's net score with the current opponent's net score
    for that hole.
-   The Runner earns a victory only when their net score is strictly
    lower than the opponent's net score.
-   A tie is **not** a victory.
-   If the Runner does not win the hole, the current matchup remains
    active.
-   The Runner stays on the same opponent until they win a hole.
-   Once the Runner wins, advance to the next Challenger in the fixed
    order.
-   After defeating the third Challenger once, return to the first
    Challenger for the second pass.
-   The other two players' scores do not affect the current head-to-head
    result, but all players' scores should continue to be recorded
    normally.

### Important example

If the Runner is playing Mike and ties or loses on holes 1, 2, 3, and 4,
the Runner remains matched against Mike for all four holes. If the
Runner finally beats Mike on hole 5, the next hole's matchup is against
Steve.

It is possible for the Runner to spend all 18 holes against the first
Challenger. In that case, the Runner does not complete the Gauntlet.

## 4. End conditions and outcome

There are six required victories in total:

  -----------------------------------------------------------------------
  Pass                                Required victories
  ----------------------------------- -----------------------------------
  First pass                          Beat Challenger 1, Challenger 2,
                                      and Challenger 3 once each

  Second pass                         Beat Challenger 1, Challenger 2,
                                      and Challenger 3 a second time
  -----------------------------------------------------------------------

-   **Successful:** The Runner earns all six victories. The game ends
    immediately when the sixth victory is recorded, even if fewer than
    18 holes have been played.
-   **Unsuccessful:** The 18th hole is completed and the Runner has
    fewer than six victories.
-   Record the final progress as `X/6` when the game ends
    unsuccessfully.

Do not continue the Gauntlet after either end condition has been met.

## 5. Game state to track

The game should maintain the following information:

-   Runner player
-   Three Challengers, in their fixed order
-   Current hole
-   Current Challenger / active matchup
-   Number of victories earned against each Challenger (`0`, `1`, or
    `2`)
-   Total victories (`0` through `6`)
-   Game status: `In Progress`, `Successful`, or `Unsuccessful`
-   Hole-by-hole scores and matchup outcomes

The total victory count should be derived from the three Challenger
victory counts, or kept in sync with them through a single authoritative
update path.

### Matchup progression logic

For each completed hole:

1.  Determine the active matchup (Runner vs. current Challenger).
2.  Compare the two players' net scores for the hole.
3.  If the Runner's net score is equal to or higher than the opponent's,
    do not change Gauntlet progress or the active matchup.
4.  If the Runner's net score is lower:
    -   Increment that Challenger's victory count by one.
    -   Increment total victories by one.
    -   If total victories reaches six, mark the game `Successful` and
        end immediately.
    -   Otherwise, advance to the next Challenger in the fixed order,
        wrapping back to Challenger 1 after Challenger 3.
5.  If the 18th hole is completed and total victories is less than six,
    mark the game `Unsuccessful`.

Ensure that a hole can only award one Gauntlet victory and that score
edits/recalculations cannot accidentally award duplicate victories.

## 6. Gauntlet leaderboard

Provide a **Gauntlet Leaderboard** visible to all participants during
the round. Its purpose is to make the Runner's progress easy to
understand at a glance.

### Runner summary

Display a prominent Runner section containing:

-   Runner's profile picture, if available
-   Runner's name
-   Total victories, formatted as `X/6`
-   A progress bar representing progress toward six victories

### Challenger grid

Display one row for each of the three Challengers, in the fixed matchup
order.

Each row should contain:

-   Challenger's profile picture, if available
-   Challenger's name
-   Their position in the order (Opponent 1, Opponent 2, Opponent 3)
-   Two victory indicators, representing the two times the Runner must
    defeat them
-   A count such as `1/2` or `2/2`

Indicator states:

-   **Green check:** The Runner has defeated this Challenger for that
    victory slot.
-   **Empty/unfilled circle:** The Runner still needs to defeat this
    Challenger for that victory slot.
-   When both indicators are green, that Challenger has been defeated
    twice.

Use the player's existing profile image when available. If no profile
image exists, show the application's normal avatar fallback (for
example, initials or a generic user icon). Do not require users to
upload a profile picture to participate.

### Current matchup emphasis

Clearly highlight the Challenger the Runner is currently facing. Use a
subtle row background, border, or current-matchup label.

Also show a concise current-matchup summary, for example:

**Current matchup: Bob vs. Steve**

"Bob needs one more victory against Steve before advancing to Dave."

The exact explanatory text should reflect the current state. Avoid
showing a current matchup once the game has ended.

### Completed and unsuccessful states

-   Keep all three Challenger rows visible for the duration of the game,
    including Challengers who have already been defeated twice.
-   When a Challenger receives their second green check, visually
    acknowledge that milestone (a brief checkmark animation is
    optional).
-   On successful completion, show a clear success state and all six
    green checks.
-   On unsuccessful completion, show an unsuccessful/round-over state
    and the final progress (for example, `4/6`).

### Live updates

The leaderboard should update as soon as a hole's scores are saved and
the result is determined.

All participants viewing the event should see the same current matchup
and progress. Use the application's existing event update / refresh
mechanism; do not create a separate scoring source of truth for the
leaderboard.

## 7. Suggested leaderboard layout

``` text
THE GAUNTLET                              IN PROGRESS

GAUNTLET RUNNER
[Photo] Bob                                  4 / 6
        [================----] 67%

CHALLENGER LEADERBOARD
Each green check represents one defeat by the Runner.

[Photo] Mike       Opponent 1       [✓] [✓]  2/2
[Photo] Steve      Opponent 2       [✓] [ ]  1/2  CURRENT
[Photo] Dave       Opponent 3       [✓] [ ]  1/2

CURRENT MATCHUP
Bob vs. Steve
Bob needs one more victory against Steve before advancing to Dave.
```

This is a conceptual layout, not a requirement to reproduce the exact
text styling. Follow the application's existing design system and
responsive layout conventions.

## 8. Example round

Players: - Bob --- Runner - Mike --- Challenger 1 - Steve --- Challenger
2 - Dave --- Challenger 3

  --------------------------------------------------------------------------
          Hole Active        Runner net Opponent net Result            Total
               matchup                                             victories
  ------------ ----------- ------------ ------------ ---------- ------------
             1 Bob                    5            5 Tie; stay           0/6
               vs. Mike                              on Mike    

             2 Bob                    5            6 Bob wins;           1/6
               vs. Mike                              advance to 
                                                     Steve      

             3 Bob                    6            5 Bob loses;          1/6
               vs. Steve                             stay on    
                                                     Steve      

             4 Bob                    4            5 Bob wins;           2/6
               vs. Steve                             advance to 
                                                     Dave       

             5 Bob                    5            5 Tie; stay           2/6
               vs. Dave                              on Dave    

             6 Bob                    4            5 Bob wins;           3/6
               vs. Dave                              return to  
                                                     Mike       

             7 Bob                    5            6 Bob wins;           4/6
               vs. Mike                              advance to 
                                                     Steve      

             8 Bob                    5            5 Tie; stay           4/6
               vs. Steve                             on Steve   

             9 Bob                    4            5 Bob wins;           5/6
               vs. Steve                             advance to 
                                                     Dave       

            10 Bob                    5            6 Bob wins;           6/6
               vs. Dave                              Gauntlet   
                                                     complete   
  --------------------------------------------------------------------------

The game ends immediately after hole 10. Holes 11--18 are not part of
the Gauntlet.

Final leaderboard: - Mike: `2/2` - Steve: `2/2` - Dave: `2/2` - Bob:
`6/6` total victories --- successful completion.

## 9. Acceptance criteria

1.  A Gauntlet game can be created for exactly four players.
2.  One player is designated as Runner; the other three are assigned a
    fixed order.
3.  The Runner's active opponent is always clear.
4.  A net-score tie does not award a victory.
5.  A Runner loss does not change the active opponent or progress.
6.  A Runner win awards exactly one victory against the active opponent
    and advances the matchup.
7.  The matchup order repeats from Challenger 1 after the Runner beats
    Challenger 3.
8.  Each Challenger can receive no more than two Gauntlet victories.
9.  The game ends immediately when all three Challengers have been
    defeated twice.
10. The game is unsuccessful after hole 18 if fewer than six victories
    have been earned.
11. The leaderboard displays the Runner's overall progress and each
    Challenger's two victory indicators.
12. The current Challenger is visually identified.
13. Existing player profile pictures are used when available, with a
    fallback when unavailable.
14. Leaderboard progress is consistent for all participants and updates
    when hole scores are saved.
15. The Gauntlet remains independent of league standings, season points,
    and league event results.
16. Editing or recalculating hole scores must not create duplicate
    victories or leave the game state inconsistent.

## 10. Implementation guidance

-   Integrate this as a pickup-game format named **The Gauntlet**.
-   Reuse existing player, profile image, event, scorecard, net-score,
    and authorization infrastructure wherever possible.
-   Follow the application's existing architecture, coding conventions,
    UI components, and responsive behavior.
-   Keep the Gauntlet's progress/state separate from league scoring and
    standings.
-   Do not assume a particular database schema or introduce duplicate
    player/profile data. Inspect the existing implementation and extend
    it consistently.
-   Ensure the current matchup and victory indicators are derived from
    persisted game state so that refreshing or reopening the event does
    not reset progress.
-   Consider score corrections explicitly: if a saved score changes
    after a victory was awarded, recalculate the affected Gauntlet
    progression deterministically from the hole results, or use the
    application's established score-revision pattern. Do not simply
    increment counters on every save.
