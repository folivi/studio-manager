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

interface VerificationEmailProps {
  verificationUrl: string;
}

export function VerificationEmail({ verificationUrl }: VerificationEmailProps) {
  return (
    <Html>
      <Head />
      <Body style={body}>
        <Container style={container}>
          <Section style={card}>
            <Text style={heading}>Welcome to studio-manager-api</Text>
            <Text style={paragraph}>Please verify your email address by clicking the button below.</Text>
            <Button style={button} href={verificationUrl}>
              Verify Email
            </Button>
            <Hr style={hr} />
            <Text style={footer}>
              This link expires in 24 hours. If you did not create an account, you can ignore this email.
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
  maxWidth: '480px',
  margin: '0 auto',
  padding: '20px',
};

const card = {
  backgroundColor: '#ffffff',
  borderRadius: '8px',
  padding: '32px',
};

const heading = {
  fontSize: '24px',
  fontWeight: 'bold' as const,
};

const paragraph = {
  fontSize: '14px',
  lineHeight: '24px',
};

const button = {
  display: 'inline-block',
  backgroundColor: '#000000',
  color: '#ffffff',
  padding: '12px 24px',
  borderRadius: '6px',
  textDecoration: 'none',
};

const hr = {
  margin: '24px 0',
  border: 'none',
  borderTop: '1px solid #e5e7eb',
};

const footer = {
  fontSize: '12px',
  color: '#6b7280',
};
