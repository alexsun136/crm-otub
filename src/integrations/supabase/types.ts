export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      app_settings: {
        Row: {
          id: boolean
          logo_url: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          id?: boolean
          logo_url?: string | null
          updated_at?: string
        }
        Update: {
          id?: boolean
          logo_url?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      client_contacts: {
        Row: {
          client_id: string
          contact_id: string
          created_at: string
          demo: boolean
          id: string
          is_primary: boolean
          owner_id: string | null
          position: string
          status: string
        }
        ComputedFields: never
        Insert: {
          client_id: string
          contact_id: string
          created_at?: string
          demo?: boolean
          id?: string
          is_primary?: boolean
          owner_id?: string | null
          position?: string
          status?: string
        }
        Update: {
          client_id?: string
          contact_id?: string
          created_at?: string
          demo?: boolean
          id?: string
          is_primary?: boolean
          owner_id?: string | null
          position?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_contacts_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_contacts_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
        ]
      }
      client_files: {
        Row: {
          client_id: string
          created_at: string
          demo: boolean
          id: string
          mime: string
          name: string
          owner_id: string | null
          path: string
          size: number
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          client_id: string
          created_at?: string
          demo?: boolean
          id?: string
          mime?: string
          name: string
          owner_id?: string | null
          path: string
          size?: number
          uploaded_by?: string | null
        }
        Update: {
          client_id?: string
          created_at?: string
          demo?: boolean
          id?: string
          mime?: string
          name?: string
          owner_id?: string | null
          path?: string
          size?: number
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "client_files_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      clients: {
        Row: {
          account: string
          acts_on_basis: string
          actual_address: string
          actual_same: boolean
          address: string
          bank: string
          bik: string
          birth_date: string | null
          comment: string
          contact_name: string
          correspondent_account: string
          created_at: string
          demo: boolean
          director_genitive: string
          director_position: string
          director_position_genitive: string
          email: string
          employee_id: string
          general_director: string
          id: string
          inn: string
          kpp: string
          last_contact: string | null
          name: string
          name_genitive: string
          number: number
          ogrn: string
          owner_id: string | null
          passport_department_code: string
          passport_issue_date: string | null
          passport_issued_by: string
          passport_number: string
          passport_series: string
          person_name: string
          phone: string
          phones: string[]
          poa_date: string | null
          poa_number: string
          poa_valid_until: string | null
          postal_address: string
          postal_same: boolean
          short_name: string
          source: string
          status: string
          type: string
          updated_at: string
          website: string
        }
        ComputedFields: never
        Insert: {
          account?: string
          acts_on_basis?: string
          actual_address?: string
          actual_same?: boolean
          address?: string
          bank?: string
          bik?: string
          birth_date?: string | null
          comment?: string
          contact_name?: string
          correspondent_account?: string
          created_at?: string
          demo?: boolean
          director_genitive?: string
          director_position?: string
          director_position_genitive?: string
          email?: string
          employee_id: string
          general_director?: string
          id?: string
          inn?: string
          kpp?: string
          last_contact?: string | null
          name: string
          name_genitive?: string
          number?: never
          ogrn?: string
          owner_id?: string | null
          passport_department_code?: string
          passport_issue_date?: string | null
          passport_issued_by?: string
          passport_number?: string
          passport_series?: string
          person_name?: string
          phone?: string
          phones?: string[]
          poa_date?: string | null
          poa_number?: string
          poa_valid_until?: string | null
          postal_address?: string
          postal_same?: boolean
          short_name?: string
          source?: string
          status?: string
          type?: string
          updated_at?: string
          website?: string
        }
        Update: {
          account?: string
          acts_on_basis?: string
          actual_address?: string
          actual_same?: boolean
          address?: string
          bank?: string
          bik?: string
          birth_date?: string | null
          comment?: string
          contact_name?: string
          correspondent_account?: string
          created_at?: string
          demo?: boolean
          director_genitive?: string
          director_position?: string
          director_position_genitive?: string
          email?: string
          employee_id?: string
          general_director?: string
          id?: string
          inn?: string
          kpp?: string
          last_contact?: string | null
          name?: string
          name_genitive?: string
          number?: never
          ogrn?: string
          owner_id?: string | null
          passport_department_code?: string
          passport_issue_date?: string | null
          passport_issued_by?: string
          passport_number?: string
          passport_series?: string
          person_name?: string
          phone?: string
          phones?: string[]
          poa_date?: string | null
          poa_number?: string
          poa_valid_until?: string | null
          postal_address?: string
          postal_same?: boolean
          short_name?: string
          source?: string
          status?: string
          type?: string
          updated_at?: string
          website?: string
        }
        Relationships: [
          {
            foreignKeyName: "clients_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      contacts: {
        Row: {
          client_id: string
          created_at: string
          demo: boolean
          email: string
          emails: string[]
          id: string
          name: string
          owner_id: string | null
          person_client_id: string | null
          phone: string
          phones: string[]
          position: string
        }
        ComputedFields: never
        Insert: {
          client_id: string
          created_at?: string
          demo?: boolean
          email?: string
          emails?: string[]
          id?: string
          name: string
          owner_id?: string | null
          person_client_id?: string | null
          phone?: string
          phones?: string[]
          position?: string
        }
        Update: {
          client_id?: string
          created_at?: string
          demo?: boolean
          email?: string
          emails?: string[]
          id?: string
          name?: string
          owner_id?: string | null
          person_client_id?: string | null
          phone?: string
          phones?: string[]
          position?: string
        }
        Relationships: [
          {
            foreignKeyName: "contacts_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contacts_person_client_id_fkey"
            columns: ["person_client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      contract_addenda: {
        Row: {
          changes: string
          created_at: string
          created_by: string | null
          date: string
          items: NonNullable<Json>
          signed_at: string | null
          document_id: string
          id: string
          number: number
          template_id: string | null
          total: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          changes?: string
          created_at?: string
          created_by?: string | null
          date?: string
          items?: NonNullable<Json>
          signed_at?: string | null
          document_id: string
          id?: string
          number?: number
          template_id?: string | null
          total?: number | null
          updated_at?: string
        }
        Update: {
          changes?: string
          created_at?: string
          created_by?: string | null
          date?: string
          items?: NonNullable<Json>
          signed_at?: string | null
          document_id?: string
          id?: string
          number?: number
          template_id?: string | null
          total?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "contract_addenda_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contract_addenda_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "document_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      contract_counters: {
        Row: {
          value: number
          year: number
        }
        ComputedFields: never
        Insert: {
          value?: number
          year: number
        }
        Update: {
          value?: number
          year?: number
        }
        Relationships: []
      }
      contract_files: {
        Row: {
          addendum_id: string | null
          created_at: string
          document_id: string
          id: string
          invoice_id: string | null
          request_id: string | null
          kind: string
          mime: string
          name: string
          path: string
          size: number
          uploaded_by: string | null
          uploaded_by_name: string
        }
        ComputedFields: never
        Insert: {
          addendum_id?: string | null
          created_at?: string
          document_id: string
          id?: string
          invoice_id?: string | null
          request_id?: string | null
          kind?: string
          mime?: string
          name: string
          path: string
          size?: number
          uploaded_by?: string | null
          uploaded_by_name?: string
        }
        Update: {
          addendum_id?: string | null
          created_at?: string
          document_id?: string
          id?: string
          invoice_id?: string | null
          request_id?: string | null
          kind?: string
          mime?: string
          name?: string
          path?: string
          size?: number
          uploaded_by?: string | null
          uploaded_by_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "contract_files_addendum_id_fkey"
            columns: ["addendum_id"]
            isOneToOne: false
            referencedRelation: "contract_addenda"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contract_files_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contract_files_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "contract_invoices"
            referencedColumns: ["id"]
          },
        ]
      }
      requests: {
        Row: {
          amount: number
          comment: string
          created_at: string
          created_by: string | null
          demo: boolean
          desired_start: string | null
          document_id: string
          id: string
          invoice_id: string | null
          item_id: string
          learners_count: number
          program_name: string
          reg_number: string
          reg_year: number | null
          registered_at: string | null
          status: string
          unit_price: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount?: number
          comment?: string
          created_at?: string
          created_by?: string | null
          demo?: boolean
          desired_start?: string | null
          document_id: string
          id?: string
          invoice_id?: string | null
          item_id: string
          learners_count?: number
          program_name?: string
          reg_number?: string
          reg_year?: number | null
          registered_at?: string | null
          status?: string
          unit_price?: number
          updated_at?: string
        }
        Update: {
          amount?: number
          comment?: string
          created_at?: string
          created_by?: string | null
          demo?: boolean
          desired_start?: string | null
          document_id?: string
          id?: string
          invoice_id?: string | null
          item_id?: string
          learners_count?: number
          program_name?: string
          reg_number?: string
          reg_year?: number | null
          registered_at?: string | null
          status?: string
          unit_price?: number
          updated_at?: string
        }
        Relationships: []
      }
      request_services: {
        Row: {
          id: string
          item_id: string
          name: string
          quantity: number
          request_id: string
          unit_price: number
        }
        ComputedFields: never
        Insert: {
          id?: string
          item_id: string
          name?: string
          quantity?: number
          request_id: string
          unit_price?: number
        }
        Update: {
          id?: string
          item_id?: string
          name?: string
          quantity?: number
          request_id?: string
          unit_price?: number
        }
        Relationships: []
      }
      contract_invoices: {
        Row: {
          addendum_id: string | null
          amount: number
          comment: string
          created_at: string
          created_by: string | null
          created_by_name: string
          date: string
          document_id: string
          id: string
          number: string
        }
        ComputedFields: never
        Insert: {
          addendum_id?: string | null
          amount?: number
          comment?: string
          created_at?: string
          created_by?: string | null
          created_by_name?: string
          date: string
          document_id: string
          id?: string
          number: string
        }
        Update: {
          addendum_id?: string | null
          amount?: number
          comment?: string
          created_at?: string
          created_by?: string | null
          created_by_name?: string
          date?: string
          document_id?: string
          id?: string
          number?: string
        }
        Relationships: [
          {
            foreignKeyName: "contract_invoices_addendum_id_fkey"
            columns: ["addendum_id"]
            isOneToOne: false
            referencedRelation: "contract_addenda"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contract_invoices_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "documents"
            referencedColumns: ["id"]
          },
        ]
      }
      deals: {
        Row: {
          amount: number
          client_id: string
          close_date: string | null
          comment: string
          contact_id: string | null
          created_at: string
          demo: boolean
          employee_id: string
          id: string
          owner_id: string | null
          stage: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount?: number
          client_id: string
          close_date?: string | null
          comment?: string
          contact_id?: string | null
          created_at?: string
          demo?: boolean
          employee_id: string
          id?: string
          owner_id?: string | null
          stage?: string
          title: string
          updated_at?: string
        }
        Update: {
          amount?: number
          client_id?: string
          close_date?: string | null
          comment?: string
          contact_id?: string | null
          created_at?: string
          demo?: boolean
          employee_id?: string
          id?: string
          owner_id?: string | null
          stage?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "deals_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      directories: {
        Row: {
          behavior: string | null
          id: string
          kind: string
          position: number
          value: string
        }
        ComputedFields: never
        Insert: {
          behavior?: string | null
          id?: string
          kind: string
          position: number
          value: string
        }
        Update: {
          behavior?: string | null
          id?: string
          kind?: string
          position?: number
          value?: string
        }
        Relationships: []
      }
      document_counters: {
        Row: {
          value: number
          year: number
        }
        ComputedFields: never
        Insert: {
          value?: number
          year: number
        }
        Update: {
          value?: number
          year?: number
        }
        Relationships: []
      }
      document_files: {
        Row: {
          addendum_id: string | null
          created_at: string
          created_by: string | null
          data: NonNullable<Json>
          document_id: string
          facsimile: boolean
          file_name: string
          file_path: string
          id: string
          template_id: string | null
          template_name: string
          template_version: number
          version: number
        }
        ComputedFields: never
        Insert: {
          addendum_id?: string | null
          created_at?: string
          created_by?: string | null
          data?: NonNullable<Json>
          document_id: string
          facsimile?: boolean
          file_name: string
          file_path: string
          id?: string
          template_id?: string | null
          template_name?: string
          template_version?: number
          version: number
        }
        Update: {
          addendum_id?: string | null
          created_at?: string
          created_by?: string | null
          data?: NonNullable<Json>
          document_id?: string
          facsimile?: boolean
          file_name?: string
          file_path?: string
          id?: string
          template_id?: string | null
          template_name?: string
          template_version?: number
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "document_files_addendum_id_fkey"
            columns: ["addendum_id"]
            isOneToOne: false
            referencedRelation: "contract_addenda"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_files_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_files_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "document_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      document_templates: {
        Row: {
          category: string
          client_types: string[]
          contract_types: string[]
          created_at: string
          description: string
          domains: string[]
          file_name: string
          file_name_pattern: string
          file_path: string
          id: string
          name: string
          required_vars: string[]
          status: string
          updated_at: string
          variables: string[]
          version: number
        }
        ComputedFields: never
        Insert: {
          category?: string
          client_types?: string[]
          contract_types?: string[]
          created_at?: string
          description?: string
          domains?: string[]
          file_name?: string
          file_name_pattern?: string
          file_path?: string
          id?: string
          name: string
          required_vars?: string[]
          status?: string
          updated_at?: string
          variables?: string[]
          version?: number
        }
        Update: {
          category?: string
          client_types?: string[]
          contract_types?: string[]
          created_at?: string
          description?: string
          domains?: string[]
          file_name?: string
          file_name_pattern?: string
          file_path?: string
          id?: string
          name?: string
          required_vars?: string[]
          status?: string
          updated_at?: string
          variables?: string[]
          version?: number
        }
        Relationships: []
      }
      documents: {
        Row: {
          client_id: string
          comment: string
          contact_id: string | null
          contract_text: NonNullable<Json>
          contract_type: string
          created_at: string
          date: string
          deal_id: string | null
          demo: boolean
          document_flow: string
          domain: string
          edo_identifier: string
          edo_operator: string
          employee_id: string
          id: string
          items: NonNullable<Json>
          kind: string
          number: string
          owner_id: string | null
          payment_terms: string
          payment_mode: string | null
          proposal_id: string | null
          purchase_number: string
          purchase_subject: string
          purchase_url: string
          service_end: string | null
          service_start: string | null
          status: string
          template_id: string | null
          text_revision: number
          total: number
          updated_at: string
          valid_days: number
          vat_text: string
        }
        ComputedFields: never
        Insert: {
          client_id: string
          comment?: string
          contact_id?: string | null
          contract_text?: NonNullable<Json>
          contract_type?: string
          created_at?: string
          date?: string
          deal_id?: string | null
          demo?: boolean
          document_flow?: string
          domain?: string
          edo_identifier?: string
          edo_operator?: string
          employee_id: string
          id?: string
          items?: NonNullable<Json>
          kind?: string
          number: string
          owner_id?: string | null
          payment_terms?: string
          payment_mode?: string | null
          proposal_id?: string | null
          purchase_number?: string
          purchase_subject?: string
          purchase_url?: string
          service_end?: string | null
          service_start?: string | null
          status?: string
          template_id?: string | null
          text_revision?: number
          total?: number
          updated_at?: string
          valid_days?: number
          vat_text?: string
        }
        Update: {
          client_id?: string
          comment?: string
          contact_id?: string | null
          contract_text?: NonNullable<Json>
          contract_type?: string
          created_at?: string
          date?: string
          deal_id?: string | null
          demo?: boolean
          document_flow?: string
          domain?: string
          edo_identifier?: string
          edo_operator?: string
          employee_id?: string
          id?: string
          items?: NonNullable<Json>
          kind?: string
          number?: string
          owner_id?: string | null
          payment_terms?: string
          payment_mode?: string | null
          proposal_id?: string | null
          purchase_number?: string
          purchase_subject?: string
          purchase_url?: string
          service_end?: string | null
          service_start?: string | null
          status?: string
          template_id?: string | null
          text_revision?: number
          total?: number
          updated_at?: string
          valid_days?: number
          vat_text?: string
        }
        Relationships: [
          {
            foreignKeyName: "documents_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_proposal_id_fkey"
            columns: ["proposal_id"]
            isOneToOne: false
            referencedRelation: "documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "document_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      employees: {
        Row: {
          active: boolean
          birth_date: string | null
          created_at: string
          demo: boolean
          email: string
          extension: string
          hired_at: string | null
          id: string
          job_title: string
          name: string
          phone: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          birth_date?: string | null
          created_at?: string
          demo?: boolean
          email?: string
          extension?: string
          hired_at?: string | null
          id?: string
          job_title?: string
          name: string
          phone?: string
          user_id?: string | null
        }
        Update: {
          active?: boolean
          birth_date?: string | null
          created_at?: string
          demo?: boolean
          email?: string
          extension?: string
          hired_at?: string | null
          id?: string
          job_title?: string
          name?: string
          phone?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "employees_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      interactions: {
        Row: {
          client_id: string
          created_at: string
          demo: boolean
          id: string
          kind: string
          owner_id: string | null
          text: string
        }
        ComputedFields: never
        Insert: {
          client_id: string
          created_at?: string
          demo?: boolean
          id?: string
          kind?: string
          owner_id?: string | null
          text: string
        }
        Update: {
          client_id?: string
          created_at?: string
          demo?: boolean
          id?: string
          kind?: string
          owner_id?: string | null
          text?: string
        }
        Relationships: [
          {
            foreignKeyName: "interactions_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      organization: {
        Row: {
          acts_on_basis: string
          actual_address: string
          contact_comment: string
          director_genitive: string
          director_name: string
          director_position: string
          director_position_genitive: string
          email: string
          extra_emails: string[]
          extra_phones: string[]
          full_name: string
          id: boolean
          inn: string
          kpp: string
          legal_address: string
          ogrn: string
          okpo: string
          okved: string
          phone: string
          postal_address: string
          short_name: string
          signature_path: string
          signature_width_mm: number
          stamp_path: string
          stamp_width_mm: number
          updated_at: string
          website: string
        }
        ComputedFields: never
        Insert: {
          acts_on_basis?: string
          actual_address?: string
          contact_comment?: string
          director_genitive?: string
          director_name?: string
          director_position?: string
          director_position_genitive?: string
          email?: string
          extra_emails?: string[]
          extra_phones?: string[]
          full_name?: string
          id?: boolean
          inn?: string
          kpp?: string
          legal_address?: string
          ogrn?: string
          okpo?: string
          okved?: string
          phone?: string
          postal_address?: string
          short_name?: string
          signature_path?: string
          signature_width_mm?: number
          stamp_path?: string
          stamp_width_mm?: number
          updated_at?: string
          website?: string
        }
        Update: {
          acts_on_basis?: string
          actual_address?: string
          contact_comment?: string
          director_genitive?: string
          director_name?: string
          director_position?: string
          director_position_genitive?: string
          email?: string
          extra_emails?: string[]
          extra_phones?: string[]
          full_name?: string
          id?: boolean
          inn?: string
          kpp?: string
          legal_address?: string
          ogrn?: string
          okpo?: string
          okved?: string
          phone?: string
          postal_address?: string
          short_name?: string
          signature_path?: string
          signature_width_mm?: number
          stamp_path?: string
          stamp_width_mm?: number
          updated_at?: string
          website?: string
        }
        Relationships: []
      }
      organization_accounts: {
        Row: {
          account: string
          bank: string
          bik: string
          correspondent_account: string
          created_at: string
          id: string
          is_primary: boolean
          status: string
        }
        ComputedFields: never
        Insert: {
          account: string
          bank: string
          bik: string
          correspondent_account?: string
          created_at?: string
          id?: string
          is_primary?: boolean
          status?: string
        }
        Update: {
          account?: string
          bank?: string
          bik?: string
          correspondent_account?: string
          created_at?: string
          id?: string
          is_primary?: boolean
          status?: string
        }
        Relationships: []
      }
      organization_license_files: {
        Row: {
          created_at: string
          id: string
          license_id: string
          mime: string
          name: string
          path: string
          size: number
          uploaded_by: string | null
          uploaded_by_name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          license_id: string
          mime?: string
          name: string
          path: string
          size?: number
          uploaded_by?: string | null
          uploaded_by_name?: string
        }
        Update: {
          created_at?: string
          id?: string
          license_id?: string
          mime?: string
          name?: string
          path?: string
          size?: number
          uploaded_by?: string | null
          uploaded_by_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_license_files_license_id_fkey"
            columns: ["license_id"]
            isOneToOne: false
            referencedRelation: "organization_licenses"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_licenses: {
        Row: {
          authority: string
          comment: string
          created_at: string
          id: string
          is_default: boolean
          issued_on: string | null
          number: string
          status: string
          valid_until: string | null
        }
        ComputedFields: never
        Insert: {
          authority?: string
          comment?: string
          created_at?: string
          id?: string
          is_default?: boolean
          issued_on?: string | null
          number: string
          status?: string
          valid_until?: string | null
        }
        Update: {
          authority?: string
          comment?: string
          created_at?: string
          id?: string
          is_default?: boolean
          issued_on?: string | null
          number?: string
          status?: string
          valid_until?: string | null
        }
        Relationships: []
      }
      profiles: {
        Row: {
          avatar_url: string
          created_at: string
          display_name: string
          id: string
          phone: string
          preferences: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string
          created_at?: string
          display_name?: string
          id: string
          phone?: string
          preferences?: NonNullable<Json>
        }
        Update: {
          avatar_url?: string
          created_at?: string
          display_name?: string
          id?: string
          phone?: string
          preferences?: NonNullable<Json>
        }
        Relationships: []
      }
      service_directions: {
        Row: {
          created_at: string
          description: string
          id: string
          name: string
          number: number
          parent_id: string | null
          status: string
          training: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string
          id?: string
          name: string
          number?: never
          parent_id?: string | null
          status?: string
          training?: boolean
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string
          id?: string
          name?: string
          number?: never
          parent_id?: string | null
          status?: string
          training?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "service_directions_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "service_directions"
            referencedColumns: ["id"]
          },
        ]
      }
      services: {
        Row: {
          characteristics: NonNullable<Json>
          created_at: string
          currency: string
          description: string
          direction_id: string
          hours: number | null
          id: string
          issued_documents: string[]
          kind: string
          name: string
          number: number
          price: number
          status: string
          unit: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          characteristics?: NonNullable<Json>
          created_at?: string
          currency?: string
          description?: string
          direction_id: string
          hours?: number | null
          id?: string
          issued_documents?: string[]
          kind?: string
          name: string
          number?: never
          price?: number
          status?: string
          unit?: string
          updated_at?: string
        }
        Update: {
          characteristics?: NonNullable<Json>
          created_at?: string
          currency?: string
          description?: string
          direction_id?: string
          hours?: number | null
          id?: string
          issued_documents?: string[]
          kind?: string
          name?: string
          number?: never
          price?: number
          status?: string
          unit?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "services_direction_id_fkey"
            columns: ["direction_id"]
            isOneToOne: false
            referencedRelation: "service_directions"
            referencedColumns: ["id"]
          },
        ]
      }
      tasks: {
        Row: {
          client_id: string | null
          comment: string
          created_at: string
          deal_id: string | null
          demo: boolean
          due_date: string
          due_time: string
          employee_id: string
          id: string
          owner_id: string | null
          priority: string
          status: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          client_id?: string | null
          comment?: string
          created_at?: string
          deal_id?: string | null
          demo?: boolean
          due_date?: string
          due_time?: string
          employee_id: string
          id?: string
          owner_id?: string | null
          priority?: string
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          client_id?: string | null
          comment?: string
          created_at?: string
          deal_id?: string | null
          demo?: boolean
          due_date?: string
          due_time?: string
          employee_id?: string
          id?: string
          owner_id?: string | null
          priority?: string
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tasks_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          facsimile: boolean
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          facsimile?: boolean
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          facsimile?: boolean
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      crm_format_phone: { Args: { _p: string }; Returns: string }
      crm_is_active: { Args: Record<PropertyKey, never>; Returns: boolean }
      crm_overview: { Args: Record<PropertyKey, never>; Returns: Json }
      crm_list_clients: {
        Args: {
          p_search?: string
          p_status?: string
          p_employee_id?: string
          p_limit?: number
          p_offset?: number
        }
        Returns: {
          id: string
          name: string
          short_name: string
          status: string
          employee_id: string
          owner_id: string | null
          last_contact: string | null
          created_at: string
          demo: boolean
          main_contact: Json
          total: number
        }[]
      }
      crm_list_documents: {
        Args: {
          p_domain?: string
          p_kind?: string
          p_search?: string
          p_status?: string
          p_limit?: number
          p_offset?: number
        }
        Returns: {
          doc: Json
          total: number
        }[]
      }
      crm_list_match: {
        Args: { p_value: string; p_term: string }
        Returns: boolean
      }
      methodist_requests: {
        Args: Record<PropertyKey, never>
        Returns: {
          id: string
          company: string
          program_name: string
          learners_count: number
          status: string
          scan_name: string | null
          scan_file_id: string | null
        }[]
      }
      register_request: {
        Args: { p_id: string; p_reg_number: string; p_reg_year: number }
        Returns: {
          id: string
          status: string
          reg_number: string
          reg_year: number
        }[]
      }
      contract_positions: {
        Args: { p_document_id: string }
        Returns: {
          item_id: string
          name: string
          doc: string
          hours: number
          quantity: number
          price: number
          unit: string
          currency: string
          summa: number
          direction_id: string | null
          direction_name: string | null
          direction_order: number | null
          service_order: number | null
          service_id: string | null
          added_quantity: number
          source_number: number
        }[]
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_supervisor: { Args: Record<PropertyKey, never>; Returns: boolean }
      manage_directory: {
        Args: { _action: string; _id?: string; _kind?: string; _value?: string }
        Returns: string
      }
    }
    Enums: {
      app_role: "admin" | "leader" | "manager" | "accountant" | "methodist"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "leader", "manager"],
    },
  },
} as const
