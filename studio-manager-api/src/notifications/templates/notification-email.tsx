import {
  Body,
  Button,
  Container,
  Head,
  Hr,
  Html,
  Section,
  Text,
} from '@react-email/components';

export interface NotificationEmailProps {
  /** First-line greeting, e.g. "Hi Alice," (optional). */
  greeting?: string;
  /** Big heading at the top of the card. */
  heading: string;
  /** Body paragraphs, in order. */
  paragraphs: string[];
  /** Optional CTA button. */
  cta?: { url: string; label: string };
  /** Optional footer note (small grey text below the hr). */
  footer?: string;
}

/**
 * Single shared email template used for every Phase-9 notification kind.
 * The dispatcher composes the props from the event payload + entity lookups.
 *
 * Kept deliberately minimal: brand polish (logo, dark mode, etc.) is a
 * post-MVP concern. The dispatcher can swap in school branding via the
 * `school.branding_logo_url` field once that work lands.
 */
export function NotificationEmail({
  greeting,
  heading,
  paragraphs,
  cta,
  footer,
}: NotificationEmailProps) {
  return (
    <Html>
      <Head />
      <Body style={body}>
        <Container style={container}>
          <Section style={card}>
            {greeting ? <Text style={greetingStyle}>{greeting}</Text> : null}
            <Text style={headingStyle}>{heading}</Text>
            {paragraphs.map((p, i) => (
              <Text key={i} style={paragraphStyle}>{p}</Text>
            ))}
            {cta ? (
              <Button style={button} href={cta.url}>
                {cta.label}
              </Button>
            ) : null}
            <Hr style={hr} />
            <Text style={footerStyle}>
              {footer ?? 'You can manage your notification preferences in your profile settings.'}
            </Text>
          </Section>
        </Container>
      </Body>
    </Html>
  );
}

const body = {
  fontFamily: 'sans-serif',
  backgroundColor: '#f4f4f5',
};

const container = {
  maxWidth: '560px',
  margin: '0 auto',
  padding: '20px',
};

const card = {
  backgroundColor: '#ffffff',
  borderRadius: '8px',
  padding: '32px',
};

const greetingStyle = {
  fontSize: '14px',
  color: '#6b7280',
  marginBottom: '8px',
};

const headingStyle = {
  fontSize: '24px',
  fontWeight: 'bold' as const,
  marginBottom: '16px',
};

const paragraphStyle = {
  fontSize: '14px',
  lineHeight: '24px',
  marginBottom: '12px',
};

const button = {
  display: 'inline-block',
  backgroundColor: '#000000',
  color: '#ffffff',
  padding: '12px 24px',
  borderRadius: '6px',
  textDecoration: 'none',
  marginTop: '8px',
};

const hr = {
  margin: '24px 0',
  border: 'none',
  borderTop: '1px solid #e5e7eb',
};

const footerStyle = {
  fontSize: '12px',
  color: '#6b7280',
};
