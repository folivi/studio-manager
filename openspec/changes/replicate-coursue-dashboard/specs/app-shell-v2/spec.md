## ADDED Requirements

### Requirement: Branded sidebar with logo
The app shell SHALL render a fixed-width left sidebar (224 px) containing: a logo mark (filled circle with a star/bolt icon) and the app name "Studio Manager" at the top, followed by primary navigation, a friends/contacts section, and a settings section at the bottom.

#### Scenario: Sidebar renders with logo
- **WHEN** any authenticated page loads
- **THEN** the sidebar is visible with the logo mark and app name in the top section

### Requirement: Primary navigation items with icons
The sidebar SHALL render navigation items grouped under an "OVERVIEW" label. Each item SHALL have an icon (HugeIcons), a label, and highlight the active route with a filled indigo/violet pill background. Items: Dashboard, Inbox, Lesson, Task, Group.

#### Scenario: Active route is highlighted
- **WHEN** the user is on `/dashboard`
- **THEN** the "Dashboard" nav item has a filled indigo background and white text; all other items have muted text

### Requirement: Friends / contacts section
The sidebar SHALL render a "FRIENDS" section below primary nav. Each friend entry SHALL show a circular avatar (initials), a name, and a relationship label (e.g., "Friend", "Old Friend"). Up to 3 entries are shown.

#### Scenario: Friends list renders
- **WHEN** the sidebar renders with mock contact data
- **THEN** up to 3 friend rows are visible with name and relationship label

### Requirement: Settings and logout section
The sidebar SHALL render a "SETTINGS" section at the bottom with a "Setting" item (gear icon) and a "Logout" item (door/exit icon in orange/red).

#### Scenario: Settings section renders
- **WHEN** the authenticated shell renders
- **THEN** the sidebar bottom section contains "Setting" and "Logout" items

### Requirement: Top navigation bar
The app shell SHALL render a fixed top bar (height 64 px) spanning the main content area. It SHALL contain: a search input with placeholder "Search your course…", an email/message icon button, a bell notification icon button, and a user profile chip (avatar + display name).

#### Scenario: Top bar renders with user profile
- **WHEN** the authenticated shell renders with mock profile data
- **THEN** the top bar shows the user's display name and avatar initials in the profile chip

#### Scenario: Search input is visible and focusable
- **WHEN** the user clicks the search input
- **THEN** the input receives focus and shows a cursor
