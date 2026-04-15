## ADDED Requirements

### Requirement: Hero banner section
The dashboard SHALL render a full-width hero banner with a violet/indigo gradient background, an "ONLINE COURSE" label, a bold headline ("Sharpen Your Skills with Professional Online Courses" adapted to dance studio context), and a "Join Now" call-to-action button with a right-arrow icon. A decorative four-pointed star graphic SHALL appear on the right side of the banner.

#### Scenario: Hero banner renders
- **WHEN** the authenticated user navigates to `/dashboard`
- **THEN** a hero card with violet gradient, headline text, and "Join Now" button is visible at the top of the main content area

### Requirement: Course progress cards row
The dashboard SHALL display a horizontal row of (up to 3) progress cards below the hero. Each card SHALL show: a colored icon, a "N/M watched" label, a course/class title, and a three-dot overflow menu trigger. Cards SHALL be evenly spaced in a grid.

#### Scenario: Progress cards render with mock data
- **WHEN** the dashboard loads with mock data containing progress entries
- **THEN** up to 3 progress cards are visible with watched counts and class titles

### Requirement: Continue watching row
The dashboard SHALL render a "Continue Watching" section with a row of course cards and left/right navigation arrow buttons. Each card SHALL contain: a colored placeholder thumbnail, a category badge (colored chip), a course title, and an instructor name with avatar. Clicking the arrow buttons SHALL scroll to the previous or next card.

#### Scenario: Next arrow scrolls row
- **WHEN** the user clicks the right arrow button in the "Continue Watching" section
- **THEN** the card row scrolls to reveal the next card(s)

#### Scenario: Category badge color matches type
- **WHEN** a card has category "FRONT END"
- **THEN** the badge renders with a teal/cyan color scheme
- **WHEN** a card has category "UI/UX DESIGN"
- **THEN** the badge renders with a violet color scheme
- **WHEN** a card has category "BRANDING"
- **THEN** the badge renders with a pink/rose color scheme

### Requirement: Your Lesson table
The dashboard SHALL render a "Your Lesson" section as a table with columns: Mentor (avatar + name + date), Type (category badge), Desc (description text), and Action (arrow icon button). A "See all" link SHALL appear in the section header.

#### Scenario: Lesson table renders rows
- **WHEN** the dashboard loads with mock lesson data
- **THEN** the lesson table shows at least one row with mentor name, category badge, and description

### Requirement: Statistics panel
The dashboard SHALL render a right-side panel titled "Statistic" with: a circular progress ring showing the user's completion percentage with their avatar at the center, a greeting ("Good Morning [Name]" with a flame emoji), a subtitle, and a grouped bar chart showing session activity by date range. A three-dot overflow menu SHALL appear in the panel header.

#### Scenario: Progress ring shows correct percentage
- **WHEN** the dashboard loads with mock statistics data containing a completion value
- **THEN** the ring stroke fills to the correct arc proportional to the percentage, and the percentage label is visible

#### Scenario: Bar chart renders activity data
- **WHEN** the dashboard loads with mock activity data for 3 date ranges
- **THEN** three bar groups are visible with proportional heights

### Requirement: Mentor list panel
The dashboard SHALL render a "Your mentor" panel below the statistics panel. Each mentor row SHALL show: a circular avatar, mentor name, a "Mentor" label, and a "Follow" button. A "+" icon button in the section header SHALL allow adding mentors. A "See All" button SHALL appear at the bottom of the list.

#### Scenario: Mentor list renders
- **WHEN** the dashboard loads with mock mentor data
- **THEN** up to 3 mentor rows are visible, each with name and Follow button
