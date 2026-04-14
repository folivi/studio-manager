## ADDED Requirements

### Requirement: Subscription purchase confirmation email

The notifications consumer SHALL send a confirmation email to the org owner when a subscription becomes `active`.

#### Scenario: On subscription.created
- **WHEN** `subscription.created` is published
- **THEN** the consumer SHALL render the `SubscriptionConfirmation` React Email template with the org name, plan name, attached add-ons, `ends_at` (formatted in the org timezone), and a link to the billing page; SHALL send it to the email of the profile referenced by `organizations.created_by`; AND SHALL persist a `notifications` row with `kind='subscription_confirmation'`

### Requirement: Subscription renewal reminder email

The notifications consumer SHALL send a renewal reminder email when the cron `subscription_renewal_reminders` publishes `subscription.renewal_due`.

#### Scenario: On subscription.renewal_due
- **WHEN** `subscription.renewal_due` is published with `{ days_remaining }`
- **THEN** the consumer SHALL render the `SubscriptionRenewalReminder` template parameterized by `days_remaining` (30 or 7), addressed to the org owner's email, and persist a `notifications` row with `kind='subscription_renewal_reminder'`

#### Scenario: T-7 reminder copies the org owner-role members
- **WHEN** `subscription.renewal_due` fires with `days_remaining=7`
- **THEN** the consumer SHALL CC every other profile that is a member of the org with role `owner` (excluding the org owner who is the `To` recipient) so the reminder is not lost if the owner is unreachable

### Requirement: Subscription payment-failure email

The notifications consumer SHALL send a payment-failure email when Stripe reports a failed invoice.

#### Scenario: On subscription.payment_failed
- **WHEN** `subscription.payment_failed` is published
- **THEN** the consumer SHALL render the `SubscriptionPaymentFailed` template (subject contains "Action required") with a link to the Stripe Customer Portal so the owner can update the card; SHALL send to the org owner's email; AND SHALL persist a `notifications` row with `kind='subscription_payment_failed'`

### Requirement: Subscription expiry warning email

The notifications consumer SHALL send a final warning email when a subscription transitions to `expired`.

#### Scenario: On subscription.expired
- **WHEN** `subscription.expired` is published
- **THEN** the consumer SHALL render the `SubscriptionExpired` template explaining that the org is now read-only and providing a renewal link; SHALL send to the org owner's email; AND SHALL persist a `notifications` row with `kind='subscription_expired'`

### Requirement: Subscription notifications bypass opt-out

Subscription-lifecycle notifications SHALL be considered transactional and SHALL be delivered regardless of the recipient's `notifications_opt_out` flag.

#### Scenario: Owner has opted out
- **WHEN** any of `subscription_confirmation`, `subscription_payment_failed`, or `subscription_expired` would be sent to a profile with `notifications_opt_out=true`
- **THEN** the consumer SHALL still send the email — these notifications carry billing-critical information that the user cannot opt out of

#### Scenario: Renewal reminder honors opt-out
- **WHEN** `subscription_renewal_reminder` would be sent to a profile with `notifications_opt_out=true`
- **THEN** the consumer SHALL skip the send and create a `notifications` row with `status='skipped'` — the owner who opted out will still receive the harder `subscription_payment_failed` and `subscription_expired` warnings, so missing the soft reminder is acceptable
