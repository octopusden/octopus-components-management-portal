import { useState } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { InlineError } from '../ui/inline-error'
import { SkeletonBlock } from '../ui/skeleton-block'
import { StatusBanner } from '../ui/status-banner'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table'
import { Input } from '../ui/input'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog'
import { RelativeTime } from '../ui/RelativeTime'
import {
  useCreateLabel,
  useDeleteLabel,
  useLabelsDictionaryFull,
  useUpdateLabel,
} from '../../hooks/useLabelsCrud'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { useToast } from '../../hooks/use-toast'
import { useAdminMode } from '../../lib/adminModeStore'
import { hasPermission, PERMISSIONS } from '../../lib/auth'
import { ApiError } from '../../lib/api'
import type { LabelEntry, LabelUpdateRequest } from '../../lib/types'

/** Human-readable reason for a 409 (duplicate value / in-use) or a 400 (blank / too long). */
function mutationErrorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 409) {
      // Duplicate value and delete-in-use both surface as 409.
      return e.message || 'Conflict — the value may already exist or is still in use.'
    }
    if (e.status === 400) return e.message || 'The value is not valid for a label.'
    return e.message || `Request failed (${e.status}).`
  }
  return e instanceof Error ? e.message : 'Unexpected error.'
}

interface FormState {
  value: string
  description: string
}

const EMPTY_FORM: FormState = { value: '', description: '' }

function LabelFormDialog({
  open,
  onOpenChange,
  title,
  description,
  initial,
  submitLabel,
  submitting,
  onSubmit,
  renameWarning,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description: string
  initial: FormState
  submitLabel: string
  submitting: boolean
  onSubmit: (form: FormState) => Promise<void>
  renameWarning?: string
}) {
  const [form, setForm] = useState<FormState>(initial)
  const [error, setError] = useState<string | null>(null)

  const valueBlank = form.value.trim().length === 0

  const submit = async () => {
    if (valueBlank) {
      setError('Value must not be blank.')
      return
    }
    try {
      await onSubmit({ value: form.value.trim(), description: (form.description ?? '').trim() })
    } catch (e) {
      setError(mutationErrorMessage(e))
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <label htmlFor="label-value" className="text-sm font-medium">
              Value
            </label>
            <Input
              id="label-value"
              value={form.value}
              onChange={(e) => {
                setForm((f) => ({ ...f, value: e.target.value }))
                setError(null)
              }}
              placeholder="e.g. java-17"
              disabled={submitting}
            />
          </div>
          <div className="space-y-2">
            <label htmlFor="label-description" className="text-sm font-medium">
              Description
            </label>
            <textarea
              id="label-description"
              value={form.description}
              onChange={(e) => {
                setForm((f) => ({ ...f, description: e.target.value }))
                setError(null)
              }}
              placeholder="Optional — what this label means."
              disabled={submitting}
              className="flex min-h-[80px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
            />
          </div>
          {renameWarning && <StatusBanner variant="warning">{renameWarning}</StatusBanner>}
          {error && <StatusBanner variant="destructive">{error}</StatusBanner>}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>
            Cancel
          </Button>
          <Button type="button" onClick={() => void submit()} disabled={submitting}>
            {submitLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function LabelsTable({
  labels,
  canManage,
  onEdit,
  onDelete,
}: {
  labels: LabelEntry[]
  canManage: boolean
  onEdit: (label: LabelEntry) => void
  onDelete: (label: LabelEntry) => void
}) {
  if (labels.length === 0) {
    return (
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Value</TableHead>
            <TableHead>Description</TableHead>
            <TableHead>Updated</TableHead>
            <TableHead className="text-right">Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell colSpan={4} className="text-center text-muted-foreground">
              No labels yet.
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
    )
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Value</TableHead>
          <TableHead>Description</TableHead>
          <TableHead>Updated</TableHead>
          <TableHead className="text-right">Actions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {labels.map((label) => (
          <TableRow key={label.id}>
            <TableCell>
              <Badge variant="outline">{label.value}</Badge>
            </TableCell>
            <TableCell className="text-muted-foreground">{label.description || '—'}</TableCell>
            <TableCell>
              <RelativeTime ts={label.updatedAt} />
            </TableCell>
            <TableCell className="text-right">
              <div className="flex items-center justify-end gap-2">
                <Button type="button" variant="outline" size="sm" disabled={!canManage} onClick={() => onEdit(label)}>
                  <Pencil className="h-4 w-4" />
                  Edit
                </Button>
                <Button
                  type="button"
                  variant="destructive-outline"
                  size="sm"
                  disabled={!canManage}
                  onClick={() => onDelete(label)}
                >
                  <Trash2 className="h-4 w-4" />
                  Delete
                </Button>
              </div>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

function DeleteLabelDialog({
  deleteTarget,
  isError,
  errorMessage,
  isPending,
  onCancel,
  onConfirm,
}: {
  deleteTarget: LabelEntry | null
  isError: boolean
  errorMessage: string
  isPending: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    <Dialog
      open={!!deleteTarget}
      onOpenChange={(o) => {
        // Keep the dialog open while a delete request is in flight (race guard).
        if (!o && isPending) return
        if (!o) onCancel()
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete label</DialogTitle>
          <DialogDescription>
            Are you sure you want to delete the label “{deleteTarget?.value}”? A value that is still in use by
            a component cannot be deleted.
          </DialogDescription>
        </DialogHeader>
        {isError && <StatusBanner variant="destructive">{errorMessage}</StatusBanner>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onCancel} disabled={isPending}>
            Cancel
          </Button>
          <Button type="button" variant="destructive" onClick={onConfirm} disabled={isPending}>
            {isPending ? 'Deleting…' : 'Delete'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/**
 * Admin Labels panel — CRUD over the labels dictionary (`/rest/api/4/labels`).
 * Reading is open; create/edit/delete need admin mode armed AND `EDIT_METADATA`.
 */
export function LabelsDictionaryPanel() {
  const { data: user } = useCurrentUser()
  const adminMode = useAdminMode((s) => s.enabled)
  const canManage = adminMode && hasPermission(user, PERMISSIONS.EDIT_METADATA)

  const { data, isPending, isError, error, refetch } = useLabelsDictionaryFull()
  const createLabel = useCreateLabel()
  const updateLabel = useUpdateLabel()
  const deleteLabel = useDeleteLabel()
  const { toast } = useToast()

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<LabelEntry | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<LabelEntry | null>(null)

  const labels = data ?? []

  const handleSubmit = async (form: FormState) => {
    if (editing) {
      const body: LabelUpdateRequest = {}
      if (form.value.trim() !== editing.value) body.value = form.value.trim()
      if ((form.description ?? '').trim() !== (editing.description ?? '')) body.description = (form.description ?? '').trim()
      if (Object.keys(body).length === 0) {
        setFormOpen(false)
        setEditing(null)
        return
      }
      await updateLabel.mutateAsync({ id: editing.id, body })
      toast({ title: 'Label updated' })
    } else {
      await createLabel.mutateAsync(form)
      toast({ title: 'Label created' })
    }
    setFormOpen(false)
    setEditing(null)
  }

  const closeDeleteDialog = () => {
    // Clear any lingering delete error so the next open starts clean.
    deleteLabel.reset()
    setDeleteTarget(null)
  }

  const handleDelete = async () => {
    if (!deleteTarget) return
    try {
      await deleteLabel.mutateAsync(deleteTarget.id)
      toast({ title: 'Label deleted' })
      closeDeleteDialog()
    } catch {
      // Keep the dialog open; the inline StatusBanner shows the 409/400 reason.
    }
  }

  if (isError) {
    return (
      <div className="space-y-3">
        <InlineError message={error instanceof Error ? error.message : 'Could not load the labels dictionary.'} />
        <Button type="button" variant="outline" onClick={() => void refetch()}>
          Retry
        </Button>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <p className="text-sm text-muted-foreground">
          The full labels dictionary used by the editor multi-select. Create, edit or remove entries; a value
          that is still in use by a component cannot be deleted.
        </p>
        <Button
          type="button"
          onClick={() => {
            setEditing(null)
            setFormOpen(true)
          }}
          disabled={!canManage}
          title={canManage ? 'Add a new label' : 'Admin mode + EDIT_METADATA required to add a label'}
        >
          <Plus className="h-4 w-4" />
          Add label
        </Button>
      </div>

      {isPending ? (
        <SkeletonBlock className="h-40 w-full" />
      ) : (
        <LabelsTable
          labels={labels}
          canManage={canManage}
          onEdit={(label) => {
            setEditing(label)
            setFormOpen(true)
          }}
          onDelete={(label) => setDeleteTarget(label)}
        />
      )}

      <LabelFormDialog
        key={formOpen ? (editing ? `edit-${editing.id}` : 'create') : 'closed'}
        open={formOpen}
        onOpenChange={(o) => {
          setFormOpen(o)
          if (!o) setEditing(null)
        }}
        title={editing ? 'Edit label' : 'Add label'}
        description={
          editing
            ? 'Change the value or description of this dictionary entry.'
            : 'Add a new value to the labels dictionary.'
        }
        initial={editing ? { value: editing.value, description: editing.description ?? '' } : EMPTY_FORM}
        submitLabel={editing ? 'Save' : 'Create'}
        submitting={createLabel.isPending || updateLabel.isPending}
        onSubmit={handleSubmit}
        renameWarning={editing ? 'Renaming changes this label on every component that uses it.' : undefined}
      />

      <DeleteLabelDialog
        deleteTarget={deleteTarget}
        isError={deleteLabel.isError}
        errorMessage={mutationErrorMessage(deleteLabel.error)}
        isPending={deleteLabel.isPending}
        onCancel={closeDeleteDialog}
        onConfirm={() => void handleDelete()}
      />
    </div>
  )
}
