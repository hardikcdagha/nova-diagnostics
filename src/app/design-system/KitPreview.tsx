"use client";

import { ArrowRight, CalendarCheck, FileText, Inbox, Phone, Trash2, Upload } from "lucide-react";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  Checkbox,
  Container,
  EmptyState,
  FeedbackProvider,
  Field,
  IconButton,
  Input,
  Section,
  SectionHeader,
  Select,
  Skeleton,
  Stat,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  Textarea,
  describedBy,
  useFeedback,
} from "@/components/ds";

const swatches: Array<{ name: string; className: string; note: string }> = [
  { name: "Ink 950", className: "bg-ink-950", note: "Primary actions, headings" },
  { name: "Ink 700", className: "bg-ink-700", note: "Secondary text on dark" },
  { name: "Teal 600", className: "bg-teal-600", note: "Accent, links" },
  { name: "Teal 50", className: "bg-teal-50", note: "Accent tint" },
  { name: "Canvas", className: "bg-canvas", note: "Page background" },
  { name: "Surface", className: "bg-surface", note: "Cards" },
  { name: "Surface muted", className: "bg-surface-muted", note: "Panels, table heads" },
  { name: "Line", className: "bg-line", note: "Borders" },
];

function Demo() {
  const { toast, confirm } = useFeedback();
  const nameHint = "As printed on the report.";

  return (
    <div className="pb-24">
      <Section tone="surface" spacing="md" className="border-b border-line">
        <Container>
          <SectionHeader
            as="h1"
            size="xl"
            eyebrow="Internal reference"
            title="Nova Diagnostics design system"
            description="Tokens and components shared by the public site, the patient portal and the staff workspace. This page only exists in local development."
          />
        </Container>
      </Section>

      <Container className="mt-12 flex flex-col gap-14">
        <section className="flex flex-col gap-5">
          <h2 className="text-lg font-semibold">Type</h2>
          <Card className="flex flex-col gap-5" data-surface="marketing">
            <p className="font-display text-display-2xl font-medium">Accurate results, explained with care.</p>
            <p className="font-display text-display-lg font-medium">
              Blood tests in Vashi, <em className="text-accent">reported by a pathologist.</em>
            </p>
            <p className="font-display text-display-md font-medium">Home sample collection across Navi Mumbai</p>
            <p className="max-w-2xl text-lg leading-8 text-fg-muted">
              Body copy is Inter at 16 to 18px with generous line height. Headings on public pages use Newsreader; staff and
              patient screens use Inter throughout for dense, scannable data.
            </p>
            <p className="text-sm text-fg-subtle">Small print and captions: 14px, subtle ink.</p>
          </Card>
        </section>

        <section className="flex flex-col gap-5">
          <h2 className="text-lg font-semibold">Colour</h2>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {swatches.map((s) => (
              <div key={s.name} className="overflow-hidden rounded-md border border-line bg-surface">
                <div className={`h-16 border-b border-line ${s.className}`} />
                <div className="p-3">
                  <p className="text-sm font-semibold">{s.name}</p>
                  <p className="text-xs text-fg-subtle">{s.note}</p>
                </div>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <Badge>Neutral</Badge>
            <Badge tone="accent" dot>
              New
            </Badge>
            <Badge tone="info" dot>
              Contacted
            </Badge>
            <Badge tone="warning" dot>
              Waiting 3 days
            </Badge>
            <Badge tone="success" dot>
              Completed
            </Badge>
            <Badge tone="danger" dot>
              Revoked
            </Badge>
          </div>
        </section>

        <section className="flex flex-col gap-5">
          <h2 className="text-lg font-semibold">Buttons</h2>
          <Card className="flex flex-col gap-5">
            <div className="flex flex-wrap items-center gap-3">
              <Button icon={<CalendarCheck />}>Book a test</Button>
              <Button variant="accent" trailingIcon={<ArrowRight />}>
                Upload prescription
              </Button>
              <Button variant="secondary" icon={<Phone />}>
                Call the lab
              </Button>
              <Button variant="ghost">Cancel</Button>
              <Button variant="danger" icon={<Trash2 />}>
                Delete
              </Button>
              <Button variant="link">View all tests</Button>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button size="sm">Small</Button>
              <Button>Medium</Button>
              <Button size="lg">Large</Button>
              <Button loading>Saving</Button>
              <Button disabled>Disabled</Button>
              <IconButton label="Upload report" icon={<Upload />} variant="secondary" />
            </div>
          </Card>
        </section>

        <section className="grid gap-6 lg:grid-cols-2">
          <div className="flex flex-col gap-5">
            <h2 className="text-lg font-semibold">Form fields</h2>
            <Card className="flex flex-col gap-5">
              <Field id="ds-name" label="Patient full name" hint={nameHint} required>
                <Input id="ds-name" placeholder="e.g. Rahul Sharma" aria-describedby={describedBy("ds-name", { hint: nameHint })} />
              </Field>
              <Field id="ds-mobile" label="Mobile number" error="Enter a 10-digit Indian mobile number." required>
                <Input
                  id="ds-mobile"
                  inputMode="numeric"
                  defaultValue="98765"
                  aria-invalid="true"
                  aria-describedby={describedBy("ds-mobile", { error: true })}
                />
              </Field>
              <Field id="ds-slot" label="Preferred time">
                <Select id="ds-slot" defaultValue="">
                  <option value="" disabled>
                    Choose a slot
                  </option>
                  <option>7:00 to 9:00 am</option>
                  <option>9:00 to 11:00 am</option>
                </Select>
              </Field>
              <Field id="ds-notes" label="Notes" optional>
                <Textarea id="ds-notes" placeholder="Anything the phlebotomist should know" />
              </Field>
              <Checkbox id="ds-fasting" label="I have been fasting for 10 to 12 hours" description="Needed for lipid profile and fasting sugar." />
            </Card>
          </div>

          <div className="flex flex-col gap-5">
            <h2 className="text-lg font-semibold">Feedback</h2>
            <div className="flex flex-col gap-3">
              <Alert tone="info" title="Reports are usually ready the same evening.">
                Some specialised tests take 24 to 48 hours.
              </Alert>
              <Alert tone="success">Appointment confirmed for 2 Dec, 7:00 to 9:00 am.</Alert>
              <Alert tone="warning" title="Letterhead not applied">
                The report was uploaded without the letterhead.
              </Alert>
              <Alert tone="danger" onDismiss={() => undefined}>
                Couldn&apos;t save the status. Check your connection and try again.
              </Alert>
            </div>
            <Card className="flex flex-wrap gap-3">
              <Button
                variant="secondary"
                onClick={() => toast({ tone: "success", title: "Status updated", description: "Marked as contacted." })}
              >
                Show toast
              </Button>
              <Button
                variant="secondary"
                onClick={() => toast({ tone: "danger", title: "Couldn't send email", description: "Try again in a minute." })}
              >
                Show error toast
              </Button>
              <Button
                variant="secondary"
                onClick={async () => {
                  const ok = await confirm({
                    title: "Revoke this report link?",
                    description: "The patient's current link will stop working immediately. You can generate a new one later.",
                    confirmLabel: "Revoke link",
                    tone: "danger",
                  });
                  toast({ tone: ok ? "success" : "info", title: ok ? "Link revoked (demo)" : "Cancelled" });
                }}
              >
                Show confirm dialog
              </Button>
            </Card>
          </div>
        </section>

        <section className="flex flex-col gap-5">
          <h2 className="text-lg font-semibold">Staff data</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Open requests" value="3" hint="1 waiting over 24 hours" icon={<Inbox />} tone="warning" />
            <Stat label="Collections today" value="5" hint="2 still to confirm" icon={<CalendarCheck />} />
            <Stat label="Reports today" value="12" hint="Uploaded since midnight IST" icon={<FileText />} />
            <Stat label="Overdue" value="1" hint="Past appointment, not closed" icon={<Inbox />} tone="danger" />
          </div>
          <Card padded={false} className="overflow-hidden">
            <CardHeader
              title="Recent reports"
              description="Demo rows, not real patients"
              actions={
                <Button size="sm" variant="secondary" icon={<Upload />}>
                  Upload
                </Button>
              }
            />
            <Table>
              <THead>
                <tr>
                  <TH>Patient</TH>
                  <TH>Report no.</TH>
                  <TH>Test</TH>
                  <TH>Date</TH>
                  <TH>Status</TH>
                  <TH className="text-right">Downloads</TH>
                </tr>
              </THead>
              <TBody>
                {[
                  ["Asha Kulkarni", "NOVA-2026-DEMO01", "CBC, ESR", "28 Nov 2026", "success", "Ready", 2],
                  ["Rohan Mehta", "NOVA-2026-DEMO02", "Lipid profile", "28 Nov 2026", "success", "Ready", 0],
                  ["Farah Shaikh", "NOVA-2026-DEMO03", "Thyroid profile", "27 Nov 2026", "danger", "Revoked", 4],
                ].map(([name, no, test, date, tone, status, dl], i) => (
                  <TR key={String(no)} interactive selected={i === 0}>
                    <TD className="font-medium">{name}</TD>
                    <TD className="font-mono text-xs text-fg-muted">{no}</TD>
                    <TD className="text-fg-muted">{test}</TD>
                    <TD className="tabular whitespace-nowrap text-fg-muted">{date}</TD>
                    <TD>
                      <Badge tone={tone as "success" | "danger"} dot>
                        {status}
                      </Badge>
                    </TD>
                    <TD className="tabular text-right">{dl}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </Card>
          <div className="grid gap-4 md:grid-cols-2">
            <Card padded={false}>
              <EmptyState
                icon={<Inbox />}
                title="No open requests"
                description="New prescription uploads, home collection bookings and enquiries will appear here."
              />
            </Card>
            <Card className="flex flex-col gap-3">
              <Skeleton className="h-4 w-1/3" />
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-24 w-full" />
            </Card>
          </div>
        </section>
      </Container>
    </div>
  );
}

export function KitPreview() {
  return (
    <FeedbackProvider>
      <Demo />
    </FeedbackProvider>
  );
}
