import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { adminSession } from '@/test/fixtures'
import { renderAt, withSession } from '@/test/render'
import { server } from '@/test/server'

import { availableActions, restoreBlockedReason } from './actions'
import type { User } from './api'

const ana: User = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'ana@exemplo.local',
  name: 'Ana Souza',
  status: 'ACTIVE',
  locked: false,
  wsecurityAdmin: false,
  emailVerified: true,
  locale: 'pt-BR',
  lastLoginAt: '2026-10-12T13:05:00Z',
  createdAt: '2026-10-01T10:00:00Z',
  version: 3,
}

const page = (content: User[]) => ({ content, page: 0, size: 20, totalElements: content.length, totalPages: 1 })
const problem = (status: number, body: object) =>
  HttpResponse.json({ status, ...body }, { status, headers: { 'Content-Type': 'application/problem+json' } })

function stubDetail(user: User = ana) {
  server.use(http.get(`/bff/api/idp/users/${user.id}`, () => HttpResponse.json(user, { headers: { ETag: '"3"' } })))
}

describe('usuários', () => {
  it('lista com busca, filtro e ordenação vindos da URL', async () => {
    withSession(adminSession)
    let search = ''
    server.use(
      http.get('/bff/api/idp/users', ({ request }) => {
        search = new URL(request.url).search
        return HttpResponse.json(page([ana]))
      }),
    )
    renderAt('/platform/users?email=ana&status=DISABLED')

    expect(await screen.findByRole('link', { name: 'Ana Souza' })).toHaveAttribute('href', `/platform/users/${ana.id}`)
    expect(search).toContain('email=ana')
    expect(search).toContain('status=DISABLED')
    expect(search).toContain('sort=createdAt%2Cdesc')
    expect(screen.getByLabelText('Status')).toHaveValue('DISABLED')
    expect(screen.getByText('12/10/2026', { exact: false })).toBeInTheDocument()
  })

  it('criação mostra no campo o erro de política de senha e de e-mail duplicado', async () => {
    withSession(adminSession)
    server.use(http.get('/bff/api/idp/users', () => HttpResponse.json(page([]))))
    let attempts = 0
    server.use(
      http.post('/bff/api/idp/users', () => {
        attempts += 1
        return attempts === 1
          ? problem(422, { type: 'https://wsecurity.dev/problems/password-policy-violation', violations: ['common'] })
          : problem(409, { type: 'https://wsecurity.dev/problems/user-email-conflict', title: 'E-mail já cadastrado' })
      }),
    )
    renderAt('/platform/users')
    await userEvent.click(await screen.findByRole('button', { name: 'Novo usuário' }))
    const dialog = screen.getByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText('E-mail'), 'novo@exemplo.local')
    await userEvent.type(within(dialog).getByLabelText('Nome'), 'Pessoa Nova')
    await userEvent.click(within(dialog).getByLabelText('Senha inicial'))
    await userEvent.type(within(dialog).getByLabelText('Senha inicial', { selector: 'input[type=password]' }), 'curta')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Criar usuário' }))
    expect(await within(dialog).findByText('A senha deve ter de 12 a 128 caracteres.')).toBeInTheDocument()
    expect(attempts).toBe(0)

    const password = within(dialog).getByLabelText('Senha inicial', { selector: 'input[type=password]' })
    await userEvent.clear(password)
    await userEvent.type(password, 'senha123456789')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Criar usuário' }))
    expect(await within(dialog).findByText(/muito comum/)).toBeInTheDocument()

    await userEvent.click(within(dialog).getByRole('button', { name: 'Criar usuário' }))
    expect(await within(dialog).findByText('Já existe um usuário com este e-mail.')).toBeInTheDocument()
  })

  it('convite cria o usuário sem senha e abre o detalhe', async () => {
    withSession(adminSession)
    stubDetail()
    let body: Record<string, unknown> = {}
    server.use(
      http.get('/bff/api/idp/users', () => HttpResponse.json(page([]))),
      http.post('/bff/api/idp/users', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>
        return HttpResponse.json(ana, { status: 201 })
      }),
    )
    const { router } = renderAt('/platform/users')
    await userEvent.click(await screen.findByRole('button', { name: 'Novo usuário' }))
    const dialog = screen.getByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText('E-mail'), 'ana@exemplo.local')
    await userEvent.type(within(dialog).getByLabelText('Nome'), 'Ana Souza')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Criar usuário' }))

    await waitFor(() => expect(router.state.location.pathname).toBe(`/platform/users/${ana.id}`))
    expect(body).toEqual({ email: 'ana@exemplo.local', name: 'Ana Souza', wsecurityAdmin: false, mfaRequired: false })
  })

  it('senha inicial com mostrar/ocultar é enviada como digitada (0006/RF-SEN-06)', async () => {
    withSession(adminSession)
    stubDetail()
    let body: Record<string, unknown> = {}
    server.use(
      http.get('/bff/api/idp/users', () => HttpResponse.json(page([]))),
      http.post('/bff/api/idp/users', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>
        return HttpResponse.json(ana, { status: 201 })
      }),
    )
    renderAt('/platform/users')
    await userEvent.click(await screen.findByRole('button', { name: 'Novo usuário' }))
    const dialog = screen.getByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText('E-mail'), 'ana@exemplo.local')
    await userEvent.type(within(dialog).getByLabelText('Nome'), 'Ana Souza')
    await userEvent.click(within(dialog).getByLabelText('Senha inicial'))
    const password = within(dialog).getByLabelText('Senha inicial', { selector: 'input[type=password]' })
    await userEvent.type(password, 'frase inicial bem longa 2026')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Mostrar senha' }))
    expect(password).toHaveAttribute('type', 'text')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Criar usuário' }))

    await waitFor(() => expect(body.password).toBe('frase inicial bem longa 2026'))
  })

  it('ações conforme o status', () => {
    const labels = (user: User) => availableActions(user).map((action) => action.action)
    expect(labels(ana)).toEqual(['disable', 'password-reset', 'mfa-require', 'delete'])
    expect(labels({ ...ana, status: 'DISABLED', locked: true })).toEqual([
      'enable',
      'unlock',
      'password-reset',
      'mfa-require',
      'delete',
    ])
    expect(labels({ ...ana, status: 'PENDING_VERIFICATION' })).toEqual([
      'enable',
      'password-reset',
      'mfa-require',
      'delete',
    ])
    expect(labels({ ...ana, status: 'DELETED' })).toEqual([])
    expect(availableActions(ana).find((action) => action.action === 'delete')?.strong).toBe(true)
  })

  it('coluna MFA mostra ativo, pendente e não usa (fase 0023, RF-MFR-01)', async () => {
    withSession(adminSession)
    const bia = { ...ana, id: '22222222-2222-4222-8222-222222222222', name: 'Bia Lima', mfaRequired: true }
    const caio = { ...ana, id: '33333333-3333-4333-8333-333333333333', name: 'Caio Reis' }
    server.use(http.get('/bff/api/idp/users', () => HttpResponse.json(page([{ ...ana, mfaEnabled: true }, bia, caio]))))
    renderAt('/platform/users')

    const row = async (name: string) => (await screen.findByRole('link', { name })).closest('tr') as HTMLElement
    expect(within(await row('Ana Souza')).getByText('ativo')).toBeInTheDocument()
    expect(within(await row('Bia Lima')).getByText('pendente')).toBeInTheDocument()
    expect(within(await row('Caio Reis')).getByText('não usa')).toBeInTheDocument()
  })

  it('criação marca "Exigir cadastro do MFA" ao escolher administrador e envia a opção (RF-MFR-02)', async () => {
    withSession(adminSession)
    stubDetail()
    let body: Record<string, unknown> = {}
    server.use(
      http.get('/bff/api/idp/users', () => HttpResponse.json(page([]))),
      http.post('/bff/api/idp/users', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>
        return HttpResponse.json(ana, { status: 201 })
      }),
    )
    renderAt('/platform/users')
    await userEvent.click(await screen.findByRole('button', { name: 'Novo usuário' }))
    const dialog = screen.getByRole('dialog')
    const mfa = within(dialog).getByLabelText(/Exigir cadastro do MFA/)
    expect(mfa).not.toBeChecked()
    await userEvent.click(within(dialog).getByLabelText(/Administrador da plataforma/))
    expect(mfa).toBeChecked()
    await userEvent.click(mfa)
    expect(mfa).not.toBeChecked()
    await userEvent.click(mfa)
    await userEvent.type(within(dialog).getByLabelText('E-mail'), 'ana@exemplo.local')
    await userEvent.type(within(dialog).getByLabelText('Nome'), 'Ana Souza')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Criar usuário' }))

    await waitFor(() => expect(body).toMatchObject({ wsecurityAdmin: true, mfaRequired: true }))
  })

  it('ações de MFA conforme a exigência e o cadastro (RF-MFR-05..07)', () => {
    const mfaActions = (user: User) =>
      availableActions(user)
        .map((action) => action.action)
        .filter((action) => action.startsWith('mfa-'))
    expect(mfaActions(ana)).toEqual(['mfa-require'])
    expect(mfaActions({ ...ana, mfaEnabled: true })).toEqual(['mfa-require', 'mfa-reset'])
    expect(mfaActions({ ...ana, mfaRequired: true })).toEqual(['mfa-release'])
    expect(mfaActions({ ...ana, mfaEnabled: true, mfaRequired: true })).toEqual(['mfa-release', 'mfa-reset'])
    const require = (user: User) => availableActions(user).find((action) => action.action === 'mfa-require')
    expect(require(ana)?.destructive).toBe(true)
    expect(require({ ...ana, mfaEnabled: true })?.destructive).toBe(false)
  })

  it('exigir MFA pelo detalhe chama a rota e mostra o estado (RF-MFR-01, RF-MFR-05)', async () => {
    withSession(adminSession)
    stubDetail()
    let required = false
    server.use(
      http.post(`/bff/api/idp/users/${ana.id}/mfa/requirement`, () => {
        required = true
        return HttpResponse.json({ ...ana, mfaRequired: true })
      }),
    )
    renderAt(`/platform/users/${ana.id}`)
    expect(await screen.findByText(/MFA: não usa/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Remover MFA' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Exigir MFA' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Exigir MFA' }))
    await waitFor(() => expect(required).toBe(true))
  })

  it('desativa pelo diálogo de confirmação', async () => {
    withSession(adminSession)
    stubDetail()
    let disabled = false
    server.use(
      http.post(`/bff/api/idp/users/${ana.id}/disable`, () => {
        disabled = true
        return HttpResponse.json({ ...ana, status: 'DISABLED' })
      }),
    )
    renderAt(`/platform/users/${ana.id}`)
    await userEvent.click(await screen.findByRole('button', { name: 'Desativar' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Desativar' }))
    await waitFor(() => expect(disabled).toBe(true))
  })

  it('exclusão exige digitar o e-mail', async () => {
    withSession(adminSession)
    stubDetail()
    renderAt(`/platform/users/${ana.id}`)
    await userEvent.click(await screen.findByRole('button', { name: 'Excluir' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText(/pode ser desfeita aqui/)).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Excluir' })).toBeDisabled()
    await userEvent.type(within(dialog).getByLabelText(/Digite/), 'ana@exemplo.local')
    expect(within(dialog).getByRole('button', { name: 'Excluir' })).toBeEnabled()
  })

  it('restaurar só aparece para exclusão da plataforma ainda não anonimizada (fase 0010)', () => {
    const labels = (user: User) => availableActions(user).map((action) => action.action)
    const deleted = { ...ana, status: 'DELETED' as const, deletedBy: 'PLATFORM' as const }
    expect(labels({ ...deleted, restorable: true })).toEqual(['restore'])
    expect(labels({ ...deleted, deletedBy: 'USER', restorable: false })).toEqual([])
    expect(restoreBlockedReason({ ...deleted, deletedBy: 'USER', restorable: false })).toMatch(/próprio usuário/)
    expect(restoreBlockedReason({ ...deleted, anonymized: true, restorable: false })).toMatch(/já foram removidos/)
    expect(restoreBlockedReason({ ...deleted, deletedBy: undefined, restorable: false })).toMatch(/origem/)
    expect(restoreBlockedReason({ ...deleted, restorable: true })).toBeUndefined()
  })

  it('restaura pelo diálogo de confirmação e mostra os dados da exclusão', async () => {
    withSession(adminSession)
    const deleted: User = {
      ...ana,
      status: 'DELETED',
      deletedAt: '2026-11-10T12:00:00Z',
      deletedBy: 'PLATFORM',
      anonymized: false,
      restorable: true,
    }
    let restored = false
    server.use(
      http.get(`/bff/api/idp/users/${ana.id}`, () =>
        HttpResponse.json(restored ? { ...ana, status: 'DISABLED' } : deleted, { headers: { ETag: '"3"' } }),
      ),
      http.post(`/bff/api/idp/users/${ana.id}/restore`, () => {
        restored = true
        return HttpResponse.json({ ...ana, status: 'DISABLED' })
      }),
    )
    renderAt(`/platform/users/${ana.id}`)
    expect(await screen.findByText(/pela plataforma/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Restaurar' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText(/status que tinha antes da exclusão/)).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Restaurar' }))
    await waitFor(() => expect(restored).toBe(true))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Restaurar' })).not.toBeInTheDocument())
  })

  it('exclusão pedida pelo usuário não oferece restaurar e explica o motivo', async () => {
    withSession(adminSession)
    stubDetail({ ...ana, status: 'DELETED', deletedBy: 'USER', anonymized: false, restorable: false })
    renderAt(`/platform/users/${ana.id}`)
    expect(await screen.findByText(/Exclusão pedida pelo próprio usuário: não pode ser desfeita/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Restaurar' })).not.toBeInTheDocument()
  })

  it('edição envia If-Match e mostra o aviso de 412', async () => {
    withSession(adminSession)
    stubDetail()
    let ifMatch: string | null = null
    server.use(
      http.patch(`/bff/api/idp/users/${ana.id}`, ({ request }) => {
        ifMatch = request.headers.get('If-Match')
        return problem(412, { title: 'Versão desatualizada' })
      }),
    )
    renderAt(`/platform/users/${ana.id}`)
    const name = await screen.findByLabelText('Nome')
    await userEvent.clear(name)
    await userEvent.type(name, 'Ana S.')
    await userEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }))
    expect(await screen.findByText('Este registro foi alterado por outra pessoa')).toBeInTheDocument()
    expect(ifMatch).toBe('"3"')
    expect(screen.getByRole('button', { name: 'Recarregar' })).toBeInTheDocument()
  })

  it('troca de e-mail pede confirmação antes de salvar (fase 0025)', async () => {
    withSession(adminSession)
    stubDetail()
    const sent: unknown[] = []
    server.use(
      http.patch(`/bff/api/idp/users/${ana.id}`, async ({ request }) => {
        sent.push(await request.json())
        return HttpResponse.json({ ...ana, email: 'ana.nova@exemplo.local', status: 'PENDING_VERIFICATION' })
      }),
    )
    renderAt(`/platform/users/${ana.id}`)
    const email = await screen.findByLabelText('E-mail')
    await userEvent.clear(email)
    await userEvent.type(email, 'ana.nova@exemplo.local')
    await userEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }))

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/todas as sessões de ana@exemplo.local terminam/)).toBeInTheDocument()
    expect(within(dialog).queryByText(/Este é o seu usuário/)).not.toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }))
    expect(sent).toHaveLength(0)

    await userEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }))
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Trocar e-mail' }))
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toMatchObject({ email: 'ana.nova@exemplo.local' })
  })

  it('o próprio administrador é avisado de que sai do console ao trocar o e-mail', async () => {
    withSession({ ...adminSession, sub: ana.id ?? '' })
    stubDetail()
    renderAt(`/platform/users/${ana.id}`)
    const email = await screen.findByLabelText('E-mail')
    await userEvent.clear(email)
    await userEvent.type(email, 'ana.nova@exemplo.local')
    await userEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }))
    expect(within(await screen.findByRole('dialog')).getByText(/Este é o seu usuário/)).toBeInTheDocument()
  })

  it('salvar sem trocar o e-mail não pede confirmação', async () => {
    withSession(adminSession)
    stubDetail()
    let patched = false
    server.use(
      http.patch(`/bff/api/idp/users/${ana.id}`, () => {
        patched = true
        return HttpResponse.json(ana)
      }),
    )
    renderAt(`/platform/users/${ana.id}`)
    const name = await screen.findByLabelText('Nome')
    await userEvent.clear(name)
    await userEvent.type(name, 'Ana S.')
    await userEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }))
    await waitFor(() => expect(patched).toBe(true))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('aba de eventos lista os eventos paginados', async () => {
    withSession(adminSession)
    stubDetail()
    server.use(
      http.get(`/bff/api/idp/users/${ana.id}/events`, ({ request }) => {
        expect(new URL(request.url).searchParams.has('aba')).toBe(false)
        return HttpResponse.json({
          content: [
            { id: 'e1', occurredAt: '2026-10-12T13:05:00Z', type: 'LOGIN_SUCCESS', outcome: 'SUCCESS', ip: '10.0.0.1' },
          ],
          page: 0,
          size: 20,
          totalElements: 1,
          totalPages: 1,
        })
      }),
    )
    renderAt(`/platform/users/${ana.id}?aba=eventos`)
    expect(await screen.findByText('Login')).toBeInTheDocument()
    expect(screen.getByText('10.0.0.1')).toBeInTheDocument()
  })

  it('aba de acessos mostra tenants, papéis e permissões por módulo', async () => {
    withSession(adminSession)
    stubDetail()
    server.use(
      http.get(`/bff/users/${ana.id}/access`, () =>
        HttpResponse.json({
          sub: ana.id,
          tenants: [
            { slug: 'acme', name: 'Acme', roles: ['owner'], permissions: ['demo.orders:write', 'core.members:write'] },
          ],
        }),
      ),
    )
    renderAt(`/platform/users/${ana.id}?aba=acessos`)
    expect(await screen.findByRole('link', { name: 'Acme' })).toHaveAttribute('href', `/t/acme/members/${ana.id}`)
    expect(screen.getByText('owner')).toBeInTheDocument()
    expect(screen.getByText('core.members:write')).toBeInTheDocument()
    expect(screen.getByText('demo.orders:write')).toBeInTheDocument()
  })

  it('aba de acessos explica o 503 do cliente de serviço', async () => {
    withSession(adminSession)
    stubDetail()
    server.use(
      http.get(`/bff/users/${ana.id}/access`, () =>
        problem(503, {
          title: 'Consulta de acessos indisponível',
          detail: 'O cliente de serviço do console não está configurado.',
        }),
      ),
    )
    renderAt(`/platform/users/${ana.id}?aba=acessos`)
    expect(await screen.findByText('Consulta indisponível')).toBeInTheDocument()
  })
})
