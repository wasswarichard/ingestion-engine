/**
 * The input for an answer. What can be answered depends on the kind of
 * question; each kind gets the control that fits it.
 */
import { Radio, Select, Stack, Text, TextInput } from '@mantine/core'
import type { Choice, DecisionDetail } from '../schemas/decisions.ts'

interface AnswerInputProps {
  decision: DecisionDetail
  /** The answer as chosen so far; null while nothing is chosen. */
  value: Choice | null
  onChange: (choice: Choice | null) => void
}

const CREDIT = [
  { value: 'keep_as_credit', label: 'Keep it as a credit of the partner' },
  { value: 'refund', label: 'Refund it' },
]

const text = (value: unknown) => (typeof value === 'string' ? value : null)

/** The control for the answer to one question. */
export function AnswerInput({ decision, value, onChange }: AnswerInputProps) {
  const { kind, options, subject } = decision
  if (kind === 'expense_account' || kind === 'fx_difference_account') {
    return (
      <Select
        label="Account"
        description="An expense account of your chart"
        placeholder="Choose an account"
        searchable
        data={(options.accounts ?? []).map((account) => ({
          value: account.number,
          label: `${account.number} ${account.name}`,
        }))}
        value={text(value?.account)}
        onChange={(account) => onChange(account === null ? null : { account })}
      />
    )
  }
  if (kind === 'unassigned_payment') {
    return (
      <Select
        label="Partner"
        description="The payment is booked on this partner's account"
        placeholder="Choose a partner"
        searchable
        data={(options.partners ?? []).map((partner) => ({
          value: partner.partnerNo,
          label: `${partner.partnerNo} ${partner.name}`,
        }))}
        value={text(value?.partnerNo)}
        onChange={(partnerNo) =>
          onChange(partnerNo === null ? null : { partnerNo })
        }
      />
    )
  }
  if (kind === 'one_cent') {
    return (
      <Radio.Group
        label="How the cent is booked"
        value={text(value?.treatment)}
        onChange={(treatment) => onChange({ treatment })}
      >
        <Stack gap="xs" mt="xs">
          <Radio
            value="add_to_net"
            label="Book the gross as the invoice states it; the net carries the cent"
          />
        </Stack>
      </Radio.Group>
    )
  }
  if (kind === 'overpayments' || kind === 'reduced_after_payment') {
    return (
      <Radio.Group
        label="What happens to the amount paid too much"
        value={text(value?.treatment)}
        onChange={(treatment) => onChange({ treatment })}
      >
        <Stack gap="xs" mt="xs">
          {CREDIT.map((option) => (
            <Radio key={option.value} value={option.value} label={option.label} />
          ))}
        </Stack>
      </Radio.Group>
    )
  }
  if (kind === 'partner_merge') {
    const partners = Array.isArray(subject.partners)
      ? subject.partners.filter((item) => typeof item === 'string')
      : []
    // Null means "two partners"; a radio needs text for it.
    const chosen =
      value === null ? null : (text(value.keep) ?? 'separate')
    return (
      <Radio.Group
        label="Are they one partner?"
        value={chosen}
        onChange={(keep) =>
          onChange({ keep: keep === 'separate' ? null : keep })
        }
      >
        <Stack gap="xs" mt="xs">
          {partners.map((partnerNo) => (
            <Radio
              key={partnerNo}
              value={partnerNo}
              label={`One partner; keep ${partnerNo}`}
            />
          ))}
          <Radio value="separate" label="They are two partners" />
        </Stack>
      </Radio.Group>
    )
  }
  if (kind === 'partner_country') {
    return (
      <TextInput
        label="Country"
        description="Two letters, for example DE"
        maxLength={2}
        w="8rem"
        value={text(value?.country) ?? ''}
        onChange={(event) => {
          const country = event.currentTarget.value.toUpperCase()
          onChange(country === '' ? null : { country })
        }}
      />
    )
  }
  return <Text c="dimmed">This page cannot answer this kind of question.</Text>
}
