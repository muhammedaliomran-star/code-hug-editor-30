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
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      admin_settings: {
        Row: {
          admin_pin_hash: string
          created_at: string
          pin_algo: string
          pin_failed_attempts: number
          pin_locked_until: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          admin_pin_hash: string
          created_at?: string
          pin_algo?: string
          pin_failed_attempts?: number
          pin_locked_until?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          admin_pin_hash?: string
          created_at?: string
          pin_algo?: string
          pin_failed_attempts?: number
          pin_locked_until?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      alert_read_states: {
        Row: {
          alert_key: string
          created_at: string
          id: string
          read_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          alert_key: string
          created_at?: string
          id?: string
          read_at?: string
          user_id: string
        }
        Update: {
          alert_key?: string
          created_at?: string
          id?: string
          read_at?: string
          user_id?: string
        }
        Relationships: []
      }
      audit_events: {
        Row: {
          actor_user_id: string | null
          after_data: Json | null
          before_data: Json | null
          created_at: string
          id: string
          operation: string
          order_id: string | null
          reason: string | null
          record_id: string | null
          record_type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          actor_user_id?: string | null
          after_data?: Json | null
          before_data?: Json | null
          created_at?: string
          id?: string
          operation: string
          order_id?: string | null
          reason?: string | null
          record_id?: string | null
          record_type: string
          user_id: string
        }
        Update: {
          actor_user_id?: string | null
          after_data?: Json | null
          before_data?: Json | null
          created_at?: string
          id?: string
          operation?: string
          order_id?: string | null
          reason?: string | null
          record_id?: string | null
          record_type?: string
          user_id?: string
        }
        Relationships: []
      }
      audit_logs: {
        Row: {
          action: string
          branch_name: string | null
          created_at: string
          details: string | null
          entity_id: string | null
          entity_name: string | null
          id: string
          ip_address: string | null
          module: string
          new_value: string | null
          old_value: string | null
          severity: string
          staff_id: string | null
          staff_name: string
          staff_role: string
          title: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          branch_name?: string | null
          created_at?: string
          details?: string | null
          entity_id?: string | null
          entity_name?: string | null
          id?: string
          ip_address?: string | null
          module: string
          new_value?: string | null
          old_value?: string | null
          severity?: string
          staff_id?: string | null
          staff_name?: string
          staff_role?: string
          title: string
          user_id: string
        }
        Update: {
          action?: string
          branch_name?: string | null
          created_at?: string
          details?: string | null
          entity_id?: string | null
          entity_name?: string | null
          id?: string
          ip_address?: string | null
          module?: string
          new_value?: string | null
          old_value?: string | null
          severity?: string
          staff_id?: string | null
          staff_name?: string
          staff_role?: string
          title?: string
          user_id?: string
        }
        Relationships: []
      }
      backup_archives: {
        Row: {
          compressed: boolean
          created_at: string
          encrypted: boolean
          file_name: string
          file_size: number
          id: string
          row_count: number
          storage_path: string
          table_count: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          compressed?: boolean
          created_at?: string
          encrypted?: boolean
          file_name: string
          file_size?: number
          id?: string
          row_count?: number
          storage_path: string
          table_count?: number
          user_id: string
        }
        Update: {
          compressed?: boolean
          created_at?: string
          encrypted?: boolean
          file_name?: string
          file_size?: number
          id?: string
          row_count?: number
          storage_path?: string
          table_count?: number
          user_id?: string
        }
        Relationships: []
      }
      backup_operations: {
        Row: {
          created_at: string
          error_message: string | null
          failed_count: number | null
          file_size: number | null
          id: string
          inserted_count: number | null
          operation_type: string
          row_count: number | null
          skipped_count: number | null
          skipped_details: NonNullable<Json>
          source: string
          status: string
          table_count: number | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          error_message?: string | null
          failed_count?: number | null
          file_size?: number | null
          id?: string
          inserted_count?: number | null
          operation_type: string
          row_count?: number | null
          skipped_count?: number | null
          skipped_details?: NonNullable<Json>
          source?: string
          status: string
          table_count?: number | null
          user_id: string
        }
        Update: {
          created_at?: string
          error_message?: string | null
          failed_count?: number | null
          file_size?: number | null
          id?: string
          inserted_count?: number | null
          operation_type?: string
          row_count?: number | null
          skipped_count?: number | null
          skipped_details?: NonNullable<Json>
          source?: string
          status?: string
          table_count?: number | null
          user_id?: string
        }
        Relationships: []
      }
      branch_stock: {
        Row: {
          branch_id: string
          id: string
          max_stock: number | null
          min_stock: number
          quantity: number
          shelf_location: string | null
          stock_item_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          branch_id: string
          id: string
          max_stock?: number | null
          min_stock?: number
          quantity?: number
          shelf_location?: string | null
          stock_item_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          branch_id?: string
          id?: string
          max_stock?: number | null
          min_stock?: number
          quantity?: number
          shelf_location?: string | null
          stock_item_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      branch_transfers: {
        Row: {
          created_at: string
          created_by: string | null
          dispatched_at: string | null
          dispatched_by: string | null
          driver_name: string | null
          driver_phone: string | null
          from_branch_id: string
          id: string
          items: NonNullable<Json>
          notes: string | null
          received_at: string | null
          received_by: string | null
          status: string
          to_branch_id: string
          transfer_number: string
          user_id: string
          vehicle_number: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          dispatched_at?: string | null
          dispatched_by?: string | null
          driver_name?: string | null
          driver_phone?: string | null
          from_branch_id: string
          id: string
          items?: NonNullable<Json>
          notes?: string | null
          received_at?: string | null
          received_by?: string | null
          status?: string
          to_branch_id: string
          transfer_number: string
          user_id: string
          vehicle_number?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          dispatched_at?: string | null
          dispatched_by?: string | null
          driver_name?: string | null
          driver_phone?: string | null
          from_branch_id?: string
          id?: string
          items?: NonNullable<Json>
          notes?: string | null
          received_at?: string | null
          received_by?: string | null
          status?: string
          to_branch_id?: string
          transfer_number?: string
          user_id?: string
          vehicle_number?: string | null
        }
        Relationships: []
      }
      branches: {
        Row: {
          created_at: string
          id: string
          is_main: boolean
          location: string | null
          manager_name: string | null
          name: string
          phone: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_main?: boolean
          location?: string | null
          manager_name?: string | null
          name: string
          phone?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          is_main?: boolean
          location?: string | null
          manager_name?: string | null
          name?: string
          phone?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      bundles: {
        Row: {
          active: boolean
          created_at: string
          discount_amount: number
          id: string
          item_keywords: NonNullable<Json>
          notes: string | null
          title: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          discount_amount?: number
          id: string
          item_keywords?: NonNullable<Json>
          notes?: string | null
          title: string
          user_id: string
        }
        Update: {
          active?: boolean
          created_at?: string
          discount_amount?: number
          id?: string
          item_keywords?: NonNullable<Json>
          notes?: string | null
          title?: string
          user_id?: string
        }
        Relationships: []
      }
      carrier_settlements: {
        Row: {
          amount: number
          carrier_id: string
          created_at: string
          id: string
          notes: string | null
          payment_method: string
          reference_number: string | null
          settled_on: string
          type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount?: number
          carrier_id: string
          created_at?: string
          id?: string
          notes?: string | null
          payment_method?: string
          reference_number?: string | null
          settled_on?: string
          type?: string
          user_id?: string
        }
        Update: {
          amount?: number
          carrier_id?: string
          created_at?: string
          id?: string
          notes?: string | null
          payment_method?: string
          reference_number?: string | null
          settled_on?: string
          type?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "carrier_settlements_carrier_id_fkey"
            columns: ["carrier_id"]
            isOneToOne: false
            referencedRelation: "shipping_carriers"
            referencedColumns: ["id"]
          },
        ]
      }
      category_budgets: {
        Row: {
          alert_threshold: number
          category: string
          created_at: string
          monthly_budget: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          alert_threshold?: number
          category: string
          created_at?: string
          monthly_budget?: number
          user_id: string
        }
        Update: {
          alert_threshold?: number
          category?: string
          created_at?: string
          monthly_budget?: number
          user_id?: string
        }
        Relationships: []
      }
      collection_call_logs: {
        Row: {
          created_at: string
          customer_id: string
          id: string
          invoice_id: string
          notes: string | null
          outcome: string
          outcome_label: string | null
          promised_amount: number | null
          promised_date: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          customer_id: string
          id: string
          invoice_id: string
          notes?: string | null
          outcome: string
          outcome_label?: string | null
          promised_amount?: number | null
          promised_date?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          customer_id?: string
          id?: string
          invoice_id?: string
          notes?: string | null
          outcome?: string
          outcome_label?: string | null
          promised_amount?: number | null
          promised_date?: string | null
          user_id?: string
        }
        Relationships: []
      }
      collection_promises: {
        Row: {
          created_at: string
          customer_id: string
          id: string
          invoice_id: string
          note: string | null
          promised_amount: number
          promised_date: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          customer_id: string
          id: string
          invoice_id: string
          note?: string | null
          promised_amount?: number
          promised_date: string
          status?: string
          user_id: string
        }
        Update: {
          created_at?: string
          customer_id?: string
          id?: string
          invoice_id?: string
          note?: string | null
          promised_amount?: number
          promised_date?: string
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      collection_snoozes: {
        Row: {
          created_at: string
          id: string
          invoice_id: string
          snoozed_until: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id: string
          invoice_id: string
          snoozed_until: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          invoice_id?: string
          snoozed_until?: string
          user_id?: string
        }
        Relationships: []
      }
      customer_balance_adjustments: {
        Row: {
          amount: number
          created_at: string
          created_by: string | null
          customer_id: string
          id: string
          kind: string
          notes: string | null
          operation_id: string
          reason: string
          status: string
          user_id: string
          void_reason: string | null
          voided_at: string | null
          voided_by: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          created_by?: string | null
          customer_id: string
          id?: string
          kind?: string
          notes?: string | null
          operation_id?: string
          reason: string
          status?: string
          user_id: string
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          created_by?: string | null
          customer_id?: string
          id?: string
          kind?: string
          notes?: string | null
          operation_id?: string
          reason?: string
          status?: string
          user_id?: string
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "customer_balance_adjustments_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_installment_plans: {
        Row: {
          created_at: string
          created_by: string | null
          customer_id: string
          first_due_date: string
          id: string
          is_active: boolean
          mode: string
          monthly_amount_cents: number
          target_months: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          customer_id: string
          first_due_date: string
          id?: string
          is_active?: boolean
          mode?: string
          monthly_amount_cents: number
          target_months: number
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          customer_id?: string
          first_due_date?: string
          id?: string
          is_active?: boolean
          mode?: string
          monthly_amount_cents?: number
          target_months?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_installment_plans_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_legacy_installment_payments: {
        Row: {
          amount: number
          created_at: string
          id: string
          installment_id: string
          notes: string | null
          paid_at: string
          user_id: string
          void_reason: string | null
          voided_at: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          id?: string
          installment_id: string
          notes?: string | null
          paid_at: string
          user_id: string
          void_reason?: string | null
          voided_at?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          installment_id?: string
          notes?: string | null
          paid_at?: string
          user_id?: string
          void_reason?: string | null
          voided_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "customer_legacy_installment_payments_installment_id_fkey"
            columns: ["installment_id"]
            isOneToOne: false
            referencedRelation: "customer_legacy_installments"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_legacy_installments: {
        Row: {
          amount: number
          created_at: string
          customer_id: string
          due_date: string
          id: string
          installment_number: number
          paid_amount: number
          paid_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          customer_id: string
          due_date: string
          id?: string
          installment_number: number
          paid_amount?: number
          paid_at?: string | null
          user_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          customer_id?: string
          due_date?: string
          id?: string
          installment_number?: number
          paid_amount?: number
          paid_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_legacy_installments_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_legacy_paper_payment_items: {
        Row: {
          acquired_date: string
          created_at: string
          id: string
          payment_id: string
          product_name: string
          profit_amount: number
          profit_percentage: number
          purchase_total: number
          purchase_unit_amount: number
          quantity: number
          sale_total: number
          sale_unit_amount: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          acquired_date?: string
          created_at?: string
          id?: string
          payment_id: string
          product_name: string
          profit_amount: number
          profit_percentage: number
          purchase_total: number
          purchase_unit_amount: number
          quantity: number
          sale_total: number
          sale_unit_amount: number
          user_id: string
        }
        Update: {
          acquired_date?: string
          created_at?: string
          id?: string
          payment_id?: string
          product_name?: string
          profit_amount?: number
          profit_percentage?: number
          purchase_total?: number
          purchase_unit_amount?: number
          quantity?: number
          sale_total?: number
          sale_unit_amount?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_legacy_paper_payment_items_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "customer_legacy_paper_payments"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_legacy_paper_payments: {
        Row: {
          amount: number
          created_at: string
          customer_id: string
          id: string
          notes: string | null
          operation_id: string | null
          paid_date: string
          paper_month: string
          user_id: string
          void_reason: string | null
          voided_at: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          customer_id: string
          id?: string
          notes?: string | null
          operation_id?: string | null
          paid_date: string
          paper_month: string
          user_id: string
          void_reason?: string | null
          voided_at?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          customer_id?: string
          id?: string
          notes?: string | null
          operation_id?: string | null
          paid_date?: string
          paper_month?: string
          user_id?: string
          void_reason?: string | null
          voided_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "customer_legacy_paper_payments_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      customers: {
        Row: {
          address: string | null
          archived: boolean
          archived_at: string | null
          assigned_staff_id: string | null
          balance_adjustment: number
          created_at: string
          credit_limit: number
          customer_code: number | null
          customer_segment: string
          customer_type: string
          debt_alert_threshold: number
          due_day: number
          due_notifications: boolean
          frozen: boolean
          id: string
          joining_date: string
          name: string
          national_id: string | null
          notes: string | null
          opening_balance: number
          paper_ledger_number: string | null
          phone: string
          preferred_contact: string
          preferred_payment_method: string
          rating: number
          status: string
          tags: string[]
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          archived?: boolean
          archived_at?: string | null
          assigned_staff_id?: string | null
          balance_adjustment?: number
          created_at?: string
          credit_limit?: number
          customer_code?: number | null
          customer_segment?: string
          customer_type?: string
          debt_alert_threshold?: number
          due_day?: number
          due_notifications?: boolean
          frozen?: boolean
          id?: string
          joining_date?: string
          name: string
          national_id?: string | null
          notes?: string | null
          opening_balance?: number
          paper_ledger_number?: string | null
          phone?: string
          preferred_contact?: string
          preferred_payment_method?: string
          rating?: number
          status?: string
          tags?: string[]
          updated_at?: string
          user_id: string
        }
        Update: {
          address?: string | null
          archived?: boolean
          archived_at?: string | null
          assigned_staff_id?: string | null
          balance_adjustment?: number
          created_at?: string
          credit_limit?: number
          customer_code?: number | null
          customer_segment?: string
          customer_type?: string
          debt_alert_threshold?: number
          due_day?: number
          due_notifications?: boolean
          frozen?: boolean
          id?: string
          joining_date?: string
          name?: string
          national_id?: string | null
          notes?: string | null
          opening_balance?: number
          paper_ledger_number?: string | null
          phone?: string
          preferred_contact?: string
          preferred_payment_method?: string
          rating?: number
          status?: string
          tags?: string[]
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      daily_notes: {
        Row: {
          date_from: string
          date_to: string
          id: string
          note: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          date_from: string
          date_to: string
          id?: string
          note?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          date_from?: string
          date_to?: string
          id?: string
          note?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      delivery_attempts: {
        Row: {
          attempt_number: number
          created_at: string
          delivered_amount: number
          id: string
          next_attempt_at: string | null
          notes: string | null
          outcome: string
          reason: string | null
          shipment_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attempt_number?: number
          created_at?: string
          delivered_amount?: number
          id?: string
          next_attempt_at?: string | null
          notes?: string | null
          outcome?: string
          reason?: string | null
          shipment_id: string
          user_id?: string
        }
        Update: {
          attempt_number?: number
          created_at?: string
          delivered_amount?: number
          id?: string
          next_attempt_at?: string | null
          notes?: string | null
          outcome?: string
          reason?: string | null
          shipment_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "delivery_attempts_shipment_id_fkey"
            columns: ["shipment_id"]
            isOneToOne: false
            referencedRelation: "shipments"
            referencedColumns: ["id"]
          },
        ]
      }
      expense_metadata: {
        Row: {
          account_id: string | null
          branch_id: string | null
          cost_center: string | null
          created_at: string
          custom_fields: Json | null
          expense_id: string
          id: string
          receipt_url: string | null
          user_id: string
          voucher_number: string | null
        }
        ComputedFields: never
        Insert: {
          account_id?: string | null
          branch_id?: string | null
          cost_center?: string | null
          created_at?: string
          custom_fields?: Json | null
          expense_id: string
          id: string
          receipt_url?: string | null
          user_id: string
          voucher_number?: string | null
        }
        Update: {
          account_id?: string | null
          branch_id?: string | null
          cost_center?: string | null
          created_at?: string
          custom_fields?: Json | null
          expense_id?: string
          id?: string
          receipt_url?: string | null
          user_id?: string
          voucher_number?: string | null
        }
        Relationships: []
      }
      expense_settings: {
        Row: {
          created_at: string
          custom_categories: Json | null
          settings: Json | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          custom_categories?: Json | null
          settings?: Json | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          custom_categories?: Json | null
          settings?: Json | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      expenses: {
        Row: {
          account_id: string | null
          amount: number
          branch_id: string | null
          category: string
          created_at: string
          expense_date: string
          id: string
          notes: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          account_id?: string | null
          amount?: number
          branch_id?: string | null
          category?: string
          created_at?: string
          expense_date?: string
          id?: string
          notes?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          account_id?: string | null
          amount?: number
          branch_id?: string | null
          category?: string
          created_at?: string
          expense_date?: string
          id?: string
          notes?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      held_invoices: {
        Row: {
          created_at: string
          customer_id: string | null
          customer_name: string | null
          customer_phone: string | null
          discount_amt: number | null
          discount_pct: number | null
          down_payment: number | null
          id: string
          installment_count: number | null
          items: NonNullable<Json>
          monthly_installment: number | null
          notes: string | null
          sale_type: string
          shipping_address: string | null
          source: string
          tax_pct: number | null
          total: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          customer_id?: string | null
          customer_name?: string | null
          customer_phone?: string | null
          discount_amt?: number | null
          discount_pct?: number | null
          down_payment?: number | null
          id: string
          installment_count?: number | null
          items?: NonNullable<Json>
          monthly_installment?: number | null
          notes?: string | null
          sale_type?: string
          shipping_address?: string | null
          source?: string
          tax_pct?: number | null
          total?: number
          user_id: string
        }
        Update: {
          created_at?: string
          customer_id?: string | null
          customer_name?: string | null
          customer_phone?: string | null
          discount_amt?: number | null
          discount_pct?: number | null
          down_payment?: number | null
          id?: string
          installment_count?: number | null
          items?: NonNullable<Json>
          monthly_installment?: number | null
          notes?: string | null
          sale_type?: string
          shipping_address?: string | null
          source?: string
          tax_pct?: number | null
          total?: number
          user_id?: string
        }
        Relationships: []
      }
      invoice_installments: {
        Row: {
          amount: number
          created_at: string
          due_date: string
          id: string
          installment_number: number
          invoice_id: string
          paid_amount: number
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          due_date: string
          id?: string
          installment_number: number
          invoice_id: string
          paid_amount?: number
          status?: string
          user_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          due_date?: string
          id?: string
          installment_number?: number
          invoice_id?: string
          paid_amount?: number
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoice_installments_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
        ]
      }
      invoice_items: {
        Row: {
          cost: number
          created_at: string
          discount_amount: number
          discount_pct: number
          id: string
          invoice_id: string
          line_total: number
          name: string
          price: number
          quantity: number
          serial_numbers: string[]
          stock_item_id: string | null
          tax_amount: number
          tax_pct: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          cost?: number
          created_at?: string
          discount_amount?: number
          discount_pct?: number
          id?: string
          invoice_id: string
          line_total?: number
          name: string
          price?: number
          quantity?: number
          serial_numbers?: string[]
          stock_item_id?: string | null
          tax_amount?: number
          tax_pct?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          cost?: number
          created_at?: string
          discount_amount?: number
          discount_pct?: number
          id?: string
          invoice_id?: string
          line_total?: number
          name?: string
          price?: number
          quantity?: number
          serial_numbers?: string[]
          stock_item_id?: string | null
          tax_amount?: number
          tax_pct?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoice_items_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoice_items_stock_item_id_fkey"
            columns: ["stock_item_id"]
            isOneToOne: false
            referencedRelation: "stock_items"
            referencedColumns: ["id"]
          },
        ]
      }
      invoice_number_sequences: {
        Row: {
          created_at: string
          next_number: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          next_number?: number
          user_id: string
        }
        Update: {
          created_at?: string
          next_number?: number
          user_id?: string
        }
        Relationships: []
      }
      invoice_refunds: {
        Row: {
          account_id: string | null
          amount: number
          created_at: string
          id: string
          invoice_id: string
          payment_method: string
          reference_number: string | null
          return_id: string
          status: string
          user_id: string
          void_reason: string | null
          voided_at: string | null
        }
        ComputedFields: never
        Insert: {
          account_id?: string | null
          amount: number
          created_at?: string
          id?: string
          invoice_id: string
          payment_method?: string
          reference_number?: string | null
          return_id: string
          status?: string
          user_id: string
          void_reason?: string | null
          voided_at?: string | null
        }
        Update: {
          account_id?: string | null
          amount?: number
          created_at?: string
          id?: string
          invoice_id?: string
          payment_method?: string
          reference_number?: string | null
          return_id?: string
          status?: string
          user_id?: string
          void_reason?: string | null
          voided_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "invoice_refunds_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoice_refunds_return_id_fkey"
            columns: ["return_id"]
            isOneToOne: false
            referencedRelation: "return_records"
            referencedColumns: ["id"]
          },
        ]
      }
      invoices: {
        Row: {
          archive_reason: string | null
          archived: boolean
          archived_at: string | null
          archived_by: string | null
          branch_id: string | null
          cashier_id: string | null
          created_at: string
          customer_id: string
          date: string | null
          delete_reason: string | null
          deleted: boolean
          deleted_at: string | null
          deleted_by: string | null
          discount_amount: number
          discount_pct: number
          down_payment: number
          down_payment_account_id: string | null
          down_payment_method: string
          down_payment_reference: string | null
          external_order_number: string | null
          first_due_date: string | null
          id: string
          installment_count: number
          internal_note: string | null
          invoice_attachment_path: string | null
          invoice_number: string | null
          last_installment_amount: number
          monthly_installment: number
          notes: string | null
          paid: number
          receipt_token: string
          source: string
          split_cash_amount: number
          split_electronic_amount: number
          split_electronic_method: string | null
          status: string
          tax_amount: number
          tax_pct: number
          total: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          archive_reason?: string | null
          archived?: boolean
          archived_at?: string | null
          archived_by?: string | null
          branch_id?: string | null
          cashier_id?: string | null
          created_at?: string
          customer_id: string
          date?: string | null
          delete_reason?: string | null
          deleted?: boolean
          deleted_at?: string | null
          deleted_by?: string | null
          discount_amount?: number
          discount_pct?: number
          down_payment?: number
          down_payment_account_id?: string | null
          down_payment_method?: string
          down_payment_reference?: string | null
          external_order_number?: string | null
          first_due_date?: string | null
          id?: string
          installment_count?: number
          internal_note?: string | null
          invoice_attachment_path?: string | null
          invoice_number?: string | null
          last_installment_amount?: number
          monthly_installment?: number
          notes?: string | null
          paid?: number
          receipt_token?: string
          source?: string
          split_cash_amount?: number
          split_electronic_amount?: number
          split_electronic_method?: string | null
          status?: string
          tax_amount?: number
          tax_pct?: number
          total?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          archive_reason?: string | null
          archived?: boolean
          archived_at?: string | null
          archived_by?: string | null
          branch_id?: string | null
          cashier_id?: string | null
          created_at?: string
          customer_id?: string
          date?: string | null
          delete_reason?: string | null
          deleted?: boolean
          deleted_at?: string | null
          deleted_by?: string | null
          discount_amount?: number
          discount_pct?: number
          down_payment?: number
          down_payment_account_id?: string | null
          down_payment_method?: string
          down_payment_reference?: string | null
          external_order_number?: string | null
          first_due_date?: string | null
          id?: string
          installment_count?: number
          internal_note?: string | null
          invoice_attachment_path?: string | null
          invoice_number?: string | null
          last_installment_amount?: number
          monthly_installment?: number
          notes?: string | null
          paid?: number
          receipt_token?: string
          source?: string
          split_cash_amount?: number
          split_electronic_amount?: number
          split_electronic_method?: string | null
          status?: string
          tax_amount?: number
          tax_pct?: number
          total?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoices_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      licenses: {
        Row: {
          billing_cycle: string
          client_name: string
          client_phone: string
          created_at: string
          currency: string
          device_fingerprint: string | null
          expiry_date: string
          hardware_included: string | null
          hardware_items: Json | null
          id: string
          installments: Json | null
          issue_date: string
          key: string
          last_active_date: string | null
          modules: NonNullable<Json>
          notes: string | null
          paid_amount: number
          shop_address: string | null
          shop_name: string
          status: string
          support_logs: Json | null
          tax_number: string | null
          tax_rate_percent: number | null
          tier: string
          tier_label: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          billing_cycle?: string
          client_name?: string
          client_phone?: string
          created_at?: string
          currency?: string
          device_fingerprint?: string | null
          expiry_date?: string
          hardware_included?: string | null
          hardware_items?: Json | null
          id?: string
          installments?: Json | null
          issue_date?: string
          key: string
          last_active_date?: string | null
          modules?: NonNullable<Json>
          notes?: string | null
          paid_amount?: number
          shop_address?: string | null
          shop_name?: string
          status?: string
          support_logs?: Json | null
          tax_number?: string | null
          tax_rate_percent?: number | null
          tier?: string
          tier_label?: string
          user_id: string
        }
        Update: {
          billing_cycle?: string
          client_name?: string
          client_phone?: string
          created_at?: string
          currency?: string
          device_fingerprint?: string | null
          expiry_date?: string
          hardware_included?: string | null
          hardware_items?: Json | null
          id?: string
          installments?: Json | null
          issue_date?: string
          key?: string
          last_active_date?: string | null
          modules?: NonNullable<Json>
          notes?: string | null
          paid_amount?: number
          shop_address?: string | null
          shop_name?: string
          status?: string
          support_logs?: Json | null
          tax_number?: string | null
          tax_rate_percent?: number | null
          tier?: string
          tier_label?: string
          user_id?: string
        }
        Relationships: []
      }
      loyalty_config: {
        Row: {
          created_at: string
          enabled: boolean
          min_points_to_redeem: number
          point_value_egp: number
          points_per_100_egp: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          enabled?: boolean
          min_points_to_redeem?: number
          point_value_egp?: number
          points_per_100_egp?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          enabled?: boolean
          min_points_to_redeem?: number
          point_value_egp?: number
          points_per_100_egp?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      paper_ledger_share_access_logs: {
        Row: {
          accessed_at: string
          customer_id: string
          id: string
          token: string
          user_agent: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          accessed_at?: string
          customer_id: string
          id?: string
          token: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          accessed_at?: string
          customer_id?: string
          id?: string
          token?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "paper_ledger_share_access_logs_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "paper_ledger_share_access_logs_token_fkey"
            columns: ["token"]
            isOneToOne: false
            referencedRelation: "paper_ledger_share_tokens"
            referencedColumns: ["token"]
          },
        ]
      }
      paper_ledger_share_tokens: {
        Row: {
          created_at: string
          customer_id: string
          expires_at: string
          last_viewed_at: string | null
          max_views: number | null
          pin_hash: string | null
          revoked_at: string | null
          share_slug: string | null
          token: string
          user_id: string
          view_count: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          customer_id: string
          expires_at?: string
          last_viewed_at?: string | null
          max_views?: number | null
          pin_hash?: string | null
          revoked_at?: string | null
          share_slug?: string | null
          token?: string
          user_id: string
          view_count?: number
        }
        Update: {
          created_at?: string
          customer_id?: string
          expires_at?: string
          last_viewed_at?: string | null
          max_views?: number | null
          pin_hash?: string | null
          revoked_at?: string | null
          share_slug?: string | null
          token?: string
          user_id?: string
          view_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "paper_ledger_share_tokens_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_vouchers: {
        Row: {
          account_id: string | null
          amount: number
          created_at: string
          created_by: string | null
          created_by_name: string | null
          customer_id: string | null
          description: string | null
          id: string
          invoice_id: string | null
          party_name: string | null
          party_phone: string | null
          payment_id: string | null
          payment_method: string
          status: string
          supplier_id: string | null
          treasury_account_id: string | null
          type: string
          updated_at: string
          user_id: string
          void_reason: string | null
          voided_at: string | null
          voucher_date: string
          voucher_number: number | null
        }
        ComputedFields: never
        Insert: {
          account_id?: string | null
          amount?: number
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          customer_id?: string | null
          description?: string | null
          id?: string
          invoice_id?: string | null
          party_name?: string | null
          party_phone?: string | null
          payment_id?: string | null
          payment_method?: string
          status?: string
          supplier_id?: string | null
          treasury_account_id?: string | null
          type?: string
          updated_at?: string
          user_id: string
          void_reason?: string | null
          voided_at?: string | null
          voucher_date?: string
          voucher_number?: number | null
        }
        Update: {
          account_id?: string | null
          amount?: number
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          customer_id?: string | null
          description?: string | null
          id?: string
          invoice_id?: string | null
          party_name?: string | null
          party_phone?: string | null
          payment_id?: string | null
          payment_method?: string
          status?: string
          supplier_id?: string | null
          treasury_account_id?: string | null
          type?: string
          updated_at?: string
          user_id?: string
          void_reason?: string | null
          voided_at?: string | null
          voucher_date?: string
          voucher_number?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "payment_vouchers_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_vouchers_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_vouchers_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_vouchers_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_vouchers_treasury_account_fk"
            columns: ["treasury_account_id"]
            isOneToOne: false
            referencedRelation: "treasury_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      payments: {
        Row: {
          account_id: string | null
          amount: number
          id: string
          invoice_id: string
          paid_at: string
          payment_method: string
          reference_number: string | null
          updated_at: string
          user_id: string
          void_reason: string | null
          voided: boolean
          voided_at: string | null
        }
        ComputedFields: never
        Insert: {
          account_id?: string | null
          amount?: number
          id?: string
          invoice_id: string
          paid_at?: string
          payment_method?: string
          reference_number?: string | null
          updated_at?: string
          user_id: string
          void_reason?: string | null
          voided?: boolean
          voided_at?: string | null
        }
        Update: {
          account_id?: string | null
          amount?: number
          id?: string
          invoice_id?: string
          paid_at?: string
          payment_method?: string
          reference_number?: string | null
          updated_at?: string
          user_id?: string
          void_reason?: string | null
          voided?: boolean
          voided_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payments_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          display_name: string
          id: string
          phone: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string
          id: string
          phone?: string
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string
          id?: string
          phone?: string
          updated_at?: string
        }
        Relationships: []
      }
      promo_coupons: {
        Row: {
          active: boolean
          code: string
          created_at: string
          customer_eligibility: string
          customer_id: string | null
          discount_type: string
          discount_value: number
          ends_at: string | null
          id: string
          is_loyalty_reward: boolean
          max_usage: number | null
          min_order_value: number
          notes: string | null
          starts_at: string
          title: string
          used_count: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          code: string
          created_at?: string
          customer_eligibility?: string
          customer_id?: string | null
          discount_type?: string
          discount_value?: number
          ends_at?: string | null
          id: string
          is_loyalty_reward?: boolean
          max_usage?: number | null
          min_order_value?: number
          notes?: string | null
          starts_at: string
          title: string
          used_count?: number
          user_id: string
        }
        Update: {
          active?: boolean
          code?: string
          created_at?: string
          customer_eligibility?: string
          customer_id?: string | null
          discount_type?: string
          discount_value?: number
          ends_at?: string | null
          id?: string
          is_loyalty_reward?: boolean
          max_usage?: number | null
          min_order_value?: number
          notes?: string | null
          starts_at?: string
          title?: string
          used_count?: number
          user_id?: string
        }
        Relationships: []
      }
      purchase_attachments: {
        Row: {
          created_at: string
          file_size: number | null
          id: string
          mime_type: string | null
          original_name: string | null
          purchase_id: string
          storage_path: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          file_size?: number | null
          id?: string
          mime_type?: string | null
          original_name?: string | null
          purchase_id: string
          storage_path: string
          user_id: string
        }
        Update: {
          created_at?: string
          file_size?: number | null
          id?: string
          mime_type?: string | null
          original_name?: string | null
          purchase_id?: string
          storage_path?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "purchase_attachments_purchase_id_fkey"
            columns: ["purchase_id"]
            isOneToOne: false
            referencedRelation: "purchases"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_items: {
        Row: {
          batch_number: string | null
          created_at: string
          expiry_date: string | null
          id: string
          name: string
          purchase_id: string
          quantity: number
          unit: string
          unit_cost: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          batch_number?: string | null
          created_at?: string
          expiry_date?: string | null
          id?: string
          name: string
          purchase_id: string
          quantity?: number
          unit?: string
          unit_cost?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          batch_number?: string | null
          created_at?: string
          expiry_date?: string | null
          id?: string
          name?: string
          purchase_id?: string
          quantity?: number
          unit?: string
          unit_cost?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "purchase_items_purchase_id_fkey"
            columns: ["purchase_id"]
            isOneToOne: false
            referencedRelation: "purchases"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_number_counters: {
        Row: {
          next_number: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          next_number?: number
          user_id: string
        }
        Update: {
          next_number?: number
          user_id?: string
        }
        Relationships: []
      }
      purchases: {
        Row: {
          archive_reason: string | null
          archived: boolean
          archived_at: string | null
          archived_by: string | null
          attachment_path: string | null
          created_at: string
          delete_reason: string | null
          deleted: boolean
          deleted_at: string | null
          deleted_by: string | null
          discount_amount: number
          due_date: string | null
          id: string
          notes: string | null
          paid_amount: number
          payment_type: string
          purchase_date: string
          purchase_number: number
          shipping_amount: number
          status: string
          subtotal: number
          supplier_id: string
          supplier_invoice_number: string | null
          tax_amount: number
          total: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          archive_reason?: string | null
          archived?: boolean
          archived_at?: string | null
          archived_by?: string | null
          attachment_path?: string | null
          created_at?: string
          delete_reason?: string | null
          deleted?: boolean
          deleted_at?: string | null
          deleted_by?: string | null
          discount_amount?: number
          due_date?: string | null
          id?: string
          notes?: string | null
          paid_amount?: number
          payment_type?: string
          purchase_date?: string
          purchase_number: number
          shipping_amount?: number
          status?: string
          subtotal?: number
          supplier_id: string
          supplier_invoice_number?: string | null
          tax_amount?: number
          total?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          archive_reason?: string | null
          archived?: boolean
          archived_at?: string | null
          archived_by?: string | null
          attachment_path?: string | null
          created_at?: string
          delete_reason?: string | null
          deleted?: boolean
          deleted_at?: string | null
          deleted_by?: string | null
          discount_amount?: number
          due_date?: string | null
          id?: string
          notes?: string | null
          paid_amount?: number
          payment_type?: string
          purchase_date?: string
          purchase_number?: number
          shipping_amount?: number
          status?: string
          subtotal?: number
          supplier_id?: string
          supplier_invoice_number?: string | null
          tax_amount?: number
          total?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "purchases_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      qty_offers: {
        Row: {
          active: boolean
          created_at: string
          discount_percentage: number
          id: string
          min_quantity: number
          notes: string | null
          title: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          discount_percentage?: number
          id: string
          min_quantity?: number
          notes?: string | null
          title: string
          user_id: string
        }
        Update: {
          active?: boolean
          created_at?: string
          discount_percentage?: number
          id?: string
          min_quantity?: number
          notes?: string | null
          title?: string
          user_id?: string
        }
        Relationships: []
      }
      reconciliation_audit_runs: {
        Row: {
          auto_fixable_count: number
          category_counts: NonNullable<Json>
          created_at: string
          critical_count: number
          data_quality_score: number
          financial_integrity_score: number
          findings: NonNullable<Json>
          findings_count: number
          health_score: number
          id: string
          notice_count: number
          scanner_version: string
          total_discrepancy: number
          trigger_source: string
          user_id: string
          warning_count: number
        }
        ComputedFields: never
        Insert: {
          auto_fixable_count?: number
          category_counts?: NonNullable<Json>
          created_at?: string
          critical_count?: number
          data_quality_score?: number
          financial_integrity_score?: number
          findings?: NonNullable<Json>
          findings_count?: number
          health_score?: number
          id?: string
          notice_count?: number
          scanner_version?: string
          total_discrepancy?: number
          trigger_source?: string
          user_id: string
          warning_count?: number
        }
        Update: {
          auto_fixable_count?: number
          category_counts?: NonNullable<Json>
          created_at?: string
          critical_count?: number
          data_quality_score?: number
          financial_integrity_score?: number
          findings?: NonNullable<Json>
          findings_count?: number
          health_score?: number
          id?: string
          notice_count?: number
          scanner_version?: string
          total_discrepancy?: number
          trigger_source?: string
          user_id?: string
          warning_count?: number
        }
        Relationships: []
      }
      recurring_expenses: {
        Row: {
          amount: number
          category: string
          created_at: string
          description: string | null
          frequency: string
          id: string
          is_active: boolean
          next_due_date: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount?: number
          category: string
          created_at?: string
          description?: string | null
          frequency?: string
          id: string
          is_active?: boolean
          next_due_date?: string | null
          user_id: string
        }
        Update: {
          amount?: number
          category?: string
          created_at?: string
          description?: string | null
          frequency?: string
          id?: string
          is_active?: boolean
          next_due_date?: string | null
          user_id?: string
        }
        Relationships: []
      }
      return_items: {
        Row: {
          created_at: string
          id: string
          name: string
          quantity: number
          return_id: string
          unit_price: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
          quantity?: number
          return_id: string
          unit_price?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          quantity?: number
          return_id?: string
          unit_price?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "return_items_return_id_fkey"
            columns: ["return_id"]
            isOneToOne: false
            referencedRelation: "return_records"
            referencedColumns: ["id"]
          },
        ]
      }
      return_records: {
        Row: {
          account_id: string | null
          created_at: string
          created_by: string | null
          id: string
          invoice_id: string | null
          notes: string | null
          payment_method: string
          purchase_id: string | null
          reason: string | null
          reference_number: string | null
          settlement_notes: string | null
          status: string
          total_amount: number
          type: string
          updated_at: string
          user_id: string
          void_reason: string | null
          voided_at: string | null
          voided_by: string | null
        }
        ComputedFields: never
        Insert: {
          account_id?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          invoice_id?: string | null
          notes?: string | null
          payment_method?: string
          purchase_id?: string | null
          reason?: string | null
          reference_number?: string | null
          settlement_notes?: string | null
          status?: string
          total_amount?: number
          type: string
          updated_at?: string
          user_id: string
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Update: {
          account_id?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          invoice_id?: string | null
          notes?: string | null
          payment_method?: string
          purchase_id?: string | null
          reason?: string | null
          reference_number?: string | null
          settlement_notes?: string | null
          status?: string
          total_amount?: number
          type?: string
          updated_at?: string
          user_id?: string
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "return_records_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "return_records_purchase_id_fkey"
            columns: ["purchase_id"]
            isOneToOne: false
            referencedRelation: "purchases"
            referencedColumns: ["id"]
          },
        ]
      }
      sales_draft_deposits: {
        Row: {
          account_id: string | null
          amount: number
          created_at: string
          draft_id: string
          id: string
          payment_method: string
          reference_number: string | null
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          account_id?: string | null
          amount: number
          created_at?: string
          draft_id: string
          id?: string
          payment_method?: string
          reference_number?: string | null
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          account_id?: string | null
          amount?: number
          created_at?: string
          draft_id?: string
          id?: string
          payment_method?: string
          reference_number?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sales_draft_deposits_draft_id_fkey"
            columns: ["draft_id"]
            isOneToOne: false
            referencedRelation: "sales_drafts"
            referencedColumns: ["id"]
          },
        ]
      }
      sales_draft_items: {
        Row: {
          cost: number
          created_at: string
          discount_pct: number
          draft_id: string
          id: string
          name: string
          price: number
          quantity: number
          stock_item_id: string | null
          tax_pct: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          cost?: number
          created_at?: string
          discount_pct?: number
          draft_id: string
          id?: string
          name: string
          price?: number
          quantity: number
          stock_item_id?: string | null
          tax_pct?: number
          user_id: string
        }
        Update: {
          cost?: number
          created_at?: string
          discount_pct?: number
          draft_id?: string
          id?: string
          name?: string
          price?: number
          quantity?: number
          stock_item_id?: string | null
          tax_pct?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sales_draft_items_draft_id_fkey"
            columns: ["draft_id"]
            isOneToOne: false
            referencedRelation: "sales_drafts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_draft_items_stock_item_id_fkey"
            columns: ["stock_item_id"]
            isOneToOne: false
            referencedRelation: "stock_items"
            referencedColumns: ["id"]
          },
        ]
      }
      sales_drafts: {
        Row: {
          created_at: string
          customer_id: string | null
          deposit_total: number
          discount_amount: number
          discount_pct: number
          draft_number: number
          expires_at: string | null
          id: string
          invoice_id: string | null
          notes: string | null
          status: string
          tax_amount: number
          tax_pct: number
          total: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          customer_id?: string | null
          deposit_total?: number
          discount_amount?: number
          discount_pct?: number
          draft_number?: number
          expires_at?: string | null
          id?: string
          invoice_id?: string | null
          notes?: string | null
          status?: string
          tax_amount?: number
          tax_pct?: number
          total?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          customer_id?: string | null
          deposit_total?: number
          discount_amount?: number
          discount_pct?: number
          draft_number?: number
          expires_at?: string | null
          id?: string
          invoice_id?: string | null
          notes?: string | null
          status?: string
          tax_amount?: number
          tax_pct?: number
          total?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sales_drafts_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_drafts_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
        ]
      }
      shifts: {
        Row: {
          actual_cash: number
          cash_sales: number
          cashier_name: string | null
          closed_at: string | null
          created_at: string
          electronic_sales: number
          expected_cash: number
          expenses: number
          id: string
          installment_sales: number
          notes: string | null
          opened_at: string | null
          opening_balance: number
          purchases: number
          returns: number
          shift_number: number
          status: string
          updated_at: string
          user_id: string
          variance: number
        }
        ComputedFields: never
        Insert: {
          actual_cash?: number
          cash_sales?: number
          cashier_name?: string | null
          closed_at?: string | null
          created_at?: string
          electronic_sales?: number
          expected_cash?: number
          expenses?: number
          id?: string
          installment_sales?: number
          notes?: string | null
          opened_at?: string | null
          opening_balance?: number
          purchases?: number
          returns?: number
          shift_number?: number
          status?: string
          updated_at?: string
          user_id: string
          variance?: number
        }
        Update: {
          actual_cash?: number
          cash_sales?: number
          cashier_name?: string | null
          closed_at?: string | null
          created_at?: string
          electronic_sales?: number
          expected_cash?: number
          expenses?: number
          id?: string
          installment_sales?: number
          notes?: string | null
          opened_at?: string | null
          opening_balance?: number
          purchases?: number
          returns?: number
          shift_number?: number
          status?: string
          updated_at?: string
          user_id?: string
          variance?: number
        }
        Relationships: []
      }
      shipment_notifications: {
        Row: {
          body: string
          created_at: string
          dedupe_key: string
          expected_delivery_date: string | null
          id: string
          kind: string
          read_at: string | null
          resolved_at: string | null
          shipment_id: string
          status: Database["public"]["Enums"]["shipment_status"] | null
          title: string
          tracking_identifier: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          dedupe_key: string
          expected_delivery_date?: string | null
          id?: string
          kind: string
          read_at?: string | null
          resolved_at?: string | null
          shipment_id: string
          status?: Database["public"]["Enums"]["shipment_status"] | null
          title: string
          tracking_identifier?: string | null
          user_id?: string
        }
        Update: {
          body?: string
          created_at?: string
          dedupe_key?: string
          expected_delivery_date?: string | null
          id?: string
          kind?: string
          read_at?: string | null
          resolved_at?: string | null
          shipment_id?: string
          status?: Database["public"]["Enums"]["shipment_status"] | null
          title?: string
          tracking_identifier?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shipment_notifications_shipment_id_fkey"
            columns: ["shipment_id"]
            isOneToOne: false
            referencedRelation: "shipments"
            referencedColumns: ["id"]
          },
        ]
      }
      shipments: {
        Row: {
          actual_delivery_date: string | null
          carrier_id: string | null
          cod_amount: number
          collected_at: string | null
          collection_status: string
          created_at: string | null
          delivered_at: string | null
          delivery_address: string | null
          expected_delivery_date: string | null
          id: string
          invoice_id: string | null
          notes: string | null
          pieces: number
          processing_at: string | null
          recipient_name: string | null
          recipient_phone: string | null
          returned_at: string | null
          settled_at: string | null
          shipped_at: string | null
          shipping_cost: number
          status: Database["public"]["Enums"]["shipment_status"] | null
          status_updated_by: string | null
          tracking_number: string | null
          updated_at: string
          user_id: string | null
          weight_kg: number
          zone_id: string | null
        }
        ComputedFields: never
        Insert: {
          actual_delivery_date?: string | null
          carrier_id?: string | null
          cod_amount?: number
          collected_at?: string | null
          collection_status?: string
          created_at?: string | null
          delivered_at?: string | null
          delivery_address?: string | null
          expected_delivery_date?: string | null
          id?: string
          invoice_id?: string | null
          notes?: string | null
          pieces?: number
          processing_at?: string | null
          recipient_name?: string | null
          recipient_phone?: string | null
          returned_at?: string | null
          settled_at?: string | null
          shipped_at?: string | null
          shipping_cost?: number
          status?: Database["public"]["Enums"]["shipment_status"] | null
          status_updated_by?: string | null
          tracking_number?: string | null
          updated_at?: string
          user_id?: string | null
          weight_kg?: number
          zone_id?: string | null
        }
        Update: {
          actual_delivery_date?: string | null
          carrier_id?: string | null
          cod_amount?: number
          collected_at?: string | null
          collection_status?: string
          created_at?: string | null
          delivered_at?: string | null
          delivery_address?: string | null
          expected_delivery_date?: string | null
          id?: string
          invoice_id?: string | null
          notes?: string | null
          pieces?: number
          processing_at?: string | null
          recipient_name?: string | null
          recipient_phone?: string | null
          returned_at?: string | null
          settled_at?: string | null
          shipped_at?: string | null
          shipping_cost?: number
          status?: Database["public"]["Enums"]["shipment_status"] | null
          status_updated_by?: string | null
          tracking_number?: string | null
          updated_at?: string
          user_id?: string | null
          weight_kg?: number
          zone_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "shipments_carrier_id_fkey"
            columns: ["carrier_id"]
            isOneToOne: false
            referencedRelation: "shipping_carriers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shipments_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shipments_zone_id_fkey"
            columns: ["zone_id"]
            isOneToOne: false
            referencedRelation: "shipping_zones"
            referencedColumns: ["id"]
          },
        ]
      }
      shipping_carriers: {
        Row: {
          active: boolean | null
          base_cost: number | null
          contact_person: string | null
          courier_token: string | null
          created_at: string | null
          email: string | null
          id: string
          name: string
          phone: string | null
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean | null
          base_cost?: number | null
          contact_person?: string | null
          courier_token?: string | null
          created_at?: string | null
          email?: string | null
          id?: string
          name: string
          phone?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          active?: boolean | null
          base_cost?: number | null
          contact_person?: string | null
          courier_token?: string | null
          created_at?: string | null
          email?: string | null
          id?: string
          name?: string
          phone?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Relationships: []
      }
      shipping_zones: {
        Row: {
          carrier_id: string | null
          created_at: string | null
          delivery_cost: number | null
          estimated_days: number | null
          id: string
          name: string
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          carrier_id?: string | null
          created_at?: string | null
          delivery_cost?: number | null
          estimated_days?: number | null
          id?: string
          name: string
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          carrier_id?: string | null
          created_at?: string | null
          delivery_cost?: number | null
          estimated_days?: number | null
          id?: string
          name?: string
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "shipping_zones_carrier_id_fkey"
            columns: ["carrier_id"]
            isOneToOne: false
            referencedRelation: "shipping_carriers"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_settings: {
        Row: {
          address: string
          alerts_enabled: boolean
          audio_alerts_enabled: boolean
          auto_backup_frequency: string
          auto_print_on_save: boolean
          backup_retention_days: number
          color_palette: string
          commercial_register: string
          created_at: string
          critical_overdue_days: number
          currency: string
          custom_expense_categories: string[]
          default_due_day: number
          default_installment_months: number
          default_vat_rate: number
          email: string
          enable_vat: boolean
          footer_note: string
          hide_cost_and_profits_from_cashier: boolean
          id: string
          invoice_prefix: string
          logo_url: string | null
          low_stock_threshold: number
          manager_pin: string | null
          manager_pin_algo: string
          manager_pin_failed_attempts: number
          manager_pin_locked_until: string | null
          max_discount_without_pin: number | null
          numerals_format: string
          open_cash_drawer_on_print: boolean
          phone: string
          prevent_invoice_deletion_without_pin: boolean
          prevent_viewing_total_analytics_without_pin: boolean
          print_paper: string
          product_barcode_prefix: string
          reminder_days_before: number
          shop_name: string
          tax_number: string
          theme: string
          thermal_paper_width: string | null
          thermal_show_barcode: boolean
          thermal_show_header: boolean
          updated_at: string
          user_id: string
          warranty_policy: string
          website: string
          whatsapp: string
          whatsapp_payment_thank_you_template: string
          whatsapp_reminder_template: string
        }
        ComputedFields: never
        Insert: {
          address?: string
          alerts_enabled?: boolean
          audio_alerts_enabled?: boolean
          auto_backup_frequency?: string
          auto_print_on_save?: boolean
          backup_retention_days?: number
          color_palette?: string
          commercial_register?: string
          created_at?: string
          critical_overdue_days?: number
          currency?: string
          custom_expense_categories?: string[]
          default_due_day?: number
          default_installment_months?: number
          default_vat_rate?: number
          email?: string
          enable_vat?: boolean
          footer_note?: string
          hide_cost_and_profits_from_cashier?: boolean
          id?: string
          invoice_prefix?: string
          logo_url?: string | null
          low_stock_threshold?: number
          manager_pin?: string | null
          manager_pin_algo?: string
          manager_pin_failed_attempts?: number
          manager_pin_locked_until?: string | null
          max_discount_without_pin?: number | null
          numerals_format?: string
          open_cash_drawer_on_print?: boolean
          phone?: string
          prevent_invoice_deletion_without_pin?: boolean
          prevent_viewing_total_analytics_without_pin?: boolean
          print_paper?: string
          product_barcode_prefix?: string
          reminder_days_before?: number
          shop_name?: string
          tax_number?: string
          theme?: string
          thermal_paper_width?: string | null
          thermal_show_barcode?: boolean
          thermal_show_header?: boolean
          updated_at?: string
          user_id: string
          warranty_policy?: string
          website?: string
          whatsapp?: string
          whatsapp_payment_thank_you_template?: string
          whatsapp_reminder_template?: string
        }
        Update: {
          address?: string
          alerts_enabled?: boolean
          audio_alerts_enabled?: boolean
          auto_backup_frequency?: string
          auto_print_on_save?: boolean
          backup_retention_days?: number
          color_palette?: string
          commercial_register?: string
          created_at?: string
          critical_overdue_days?: number
          currency?: string
          custom_expense_categories?: string[]
          default_due_day?: number
          default_installment_months?: number
          default_vat_rate?: number
          email?: string
          enable_vat?: boolean
          footer_note?: string
          hide_cost_and_profits_from_cashier?: boolean
          id?: string
          invoice_prefix?: string
          logo_url?: string | null
          low_stock_threshold?: number
          manager_pin?: string | null
          manager_pin_algo?: string
          manager_pin_failed_attempts?: number
          manager_pin_locked_until?: string | null
          max_discount_without_pin?: number | null
          numerals_format?: string
          open_cash_drawer_on_print?: boolean
          phone?: string
          prevent_invoice_deletion_without_pin?: boolean
          prevent_viewing_total_analytics_without_pin?: boolean
          print_paper?: string
          product_barcode_prefix?: string
          reminder_days_before?: number
          shop_name?: string
          tax_number?: string
          theme?: string
          thermal_paper_width?: string | null
          thermal_show_barcode?: boolean
          thermal_show_header?: boolean
          updated_at?: string
          user_id?: string
          warranty_policy?: string
          website?: string
          whatsapp?: string
          whatsapp_payment_thank_you_template?: string
          whatsapp_reminder_template?: string
        }
        Relationships: []
      }
      staff_attendance: {
        Row: {
          branch_name: string | null
          clock_in: string
          clock_out: string | null
          created_at: string
          date: string
          id: string
          notes: string | null
          staff_id: string
          staff_name: string
          status: string
          total_hours: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          branch_name?: string | null
          clock_in: string
          clock_out?: string | null
          created_at?: string
          date: string
          id: string
          notes?: string | null
          staff_id: string
          staff_name: string
          status?: string
          total_hours?: number
          user_id: string
        }
        Update: {
          branch_name?: string | null
          clock_in?: string
          clock_out?: string | null
          created_at?: string
          date?: string
          id?: string
          notes?: string | null
          staff_id?: string
          staff_name?: string
          status?: string
          total_hours?: number
          user_id?: string
        }
        Relationships: []
      }
      staff_members: {
        Row: {
          base_salary: number
          branch_name: string | null
          commission_pct: number
          created_at: string
          id: string
          is_active: boolean
          name: string
          notes: string | null
          permissions: Json | null
          phone: string | null
          pin_code: string | null
          role: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          base_salary?: number
          branch_name?: string | null
          commission_pct?: number
          created_at?: string
          id: string
          is_active?: boolean
          name: string
          notes?: string | null
          permissions?: Json | null
          phone?: string | null
          pin_code?: string | null
          role?: string
          user_id: string
        }
        Update: {
          base_salary?: number
          branch_name?: string | null
          commission_pct?: number
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
          notes?: string | null
          permissions?: Json | null
          phone?: string | null
          pin_code?: string | null
          role?: string
          user_id?: string
        }
        Relationships: []
      }
      stock_adjustments: {
        Row: {
          created_at: string
          delta: number
          id: string
          notes: string | null
          reason: string
          stock_item_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          delta: number
          id?: string
          notes?: string | null
          reason: string
          stock_item_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          delta?: number
          id?: string
          notes?: string | null
          reason?: string
          stock_item_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "stock_adjustments_stock_item_id_fkey"
            columns: ["stock_item_id"]
            isOneToOne: false
            referencedRelation: "stock_items"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_items: {
        Row: {
          archived: boolean
          barcode: string | null
          base_cost: number
          category: string | null
          created_at: string
          id: string
          image_url: string | null
          item_type: string | null
          last_unit_cost: number
          low_stock_alert: number | null
          min_stock: number
          name: string
          notes: string | null
          product_code: number
          quantity: number
          rent_cost: number
          reserved_quantity: number
          sale_price: number
          season: string | null
          size: string | null
          supplier_id: string | null
          transport_cost: number
          updated_at: string
          user_id: string
          variants: NonNullable<Json>
          waste_pct: number
        }
        ComputedFields: never
        Insert: {
          archived?: boolean
          barcode?: string | null
          base_cost?: number
          category?: string | null
          created_at?: string
          id?: string
          image_url?: string | null
          item_type?: string | null
          last_unit_cost?: number
          low_stock_alert?: number | null
          min_stock?: number
          name: string
          notes?: string | null
          product_code?: number
          quantity?: number
          rent_cost?: number
          reserved_quantity?: number
          sale_price?: number
          season?: string | null
          size?: string | null
          supplier_id?: string | null
          transport_cost?: number
          updated_at?: string
          user_id: string
          variants?: NonNullable<Json>
          waste_pct?: number
        }
        Update: {
          archived?: boolean
          barcode?: string | null
          base_cost?: number
          category?: string | null
          created_at?: string
          id?: string
          image_url?: string | null
          item_type?: string | null
          last_unit_cost?: number
          low_stock_alert?: number | null
          min_stock?: number
          name?: string
          notes?: string | null
          product_code?: number
          quantity?: number
          rent_cost?: number
          reserved_quantity?: number
          sale_price?: number
          season?: string | null
          size?: string | null
          supplier_id?: string | null
          transport_cost?: number
          updated_at?: string
          user_id?: string
          variants?: NonNullable<Json>
          waste_pct?: number
        }
        Relationships: [
          {
            foreignKeyName: "stock_items_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_movements: {
        Row: {
          created_at: string
          id: string
          movement_type: string
          notes: string | null
          quantity: number
          reference_id: string | null
          stock_item_id: string | null
          unit_cost: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          movement_type: string
          notes?: string | null
          quantity: number
          reference_id?: string | null
          stock_item_id?: string | null
          unit_cost?: number
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          movement_type?: string
          notes?: string | null
          quantity?: number
          reference_id?: string | null
          stock_item_id?: string | null
          unit_cost?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "stock_movements_stock_item_id_fkey"
            columns: ["stock_item_id"]
            isOneToOne: false
            referencedRelation: "stock_items"
            referencedColumns: ["id"]
          },
        ]
      }
      supplier_payments: {
        Row: {
          amount: number
          id: string
          notes: string | null
          paid_at: string
          payment_method: string | null
          purchase_id: string | null
          supplier_id: string
          updated_at: string
          user_id: string
          voided: boolean
          voided_at: string | null
          voided_reason: string | null
        }
        ComputedFields: never
        Insert: {
          amount?: number
          id?: string
          notes?: string | null
          paid_at?: string
          payment_method?: string | null
          purchase_id?: string | null
          supplier_id: string
          updated_at?: string
          user_id: string
          voided?: boolean
          voided_at?: string | null
          voided_reason?: string | null
        }
        Update: {
          amount?: number
          id?: string
          notes?: string | null
          paid_at?: string
          payment_method?: string | null
          purchase_id?: string | null
          supplier_id?: string
          updated_at?: string
          user_id?: string
          voided?: boolean
          voided_at?: string | null
          voided_reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "supplier_payments_purchase_id_fkey"
            columns: ["purchase_id"]
            isOneToOne: false
            referencedRelation: "purchases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_payments_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      suppliers: {
        Row: {
          archived: boolean
          archived_at: string | null
          contact: string
          created_at: string
          id: string
          name: string
          national_id: string | null
          notes: string | null
          opening_balance: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          archived?: boolean
          archived_at?: string | null
          contact?: string
          created_at?: string
          id?: string
          name: string
          national_id?: string | null
          notes?: string | null
          opening_balance?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          archived?: boolean
          archived_at?: string | null
          contact?: string
          created_at?: string
          id?: string
          name?: string
          national_id?: string | null
          notes?: string | null
          opening_balance?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      team_invites: {
        Row: {
          accepted_at: string | null
          accepted_by: string | null
          created_at: string
          email: string
          expires_at: string
          id: string
          invited_by: string
          role: Database["public"]["Enums"]["app_role"]
          status: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          accepted_by?: string | null
          created_at?: string
          email: string
          expires_at?: string
          id?: string
          invited_by: string
          role: Database["public"]["Enums"]["app_role"]
          status?: string
        }
        Update: {
          accepted_at?: string | null
          accepted_by?: string | null
          created_at?: string
          email?: string
          expires_at?: string
          id?: string
          invited_by?: string
          role?: Database["public"]["Enums"]["app_role"]
          status?: string
        }
        Relationships: []
      }
      treasury_accounts: {
        Row: {
          account_number: string | null
          active: boolean
          bank_name: string | null
          color: string
          created_at: string
          id: string
          initial_balance: number
          local_key: string | null
          name: string
          type: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          account_number?: string | null
          active?: boolean
          bank_name?: string | null
          color?: string
          created_at?: string
          id?: string
          initial_balance?: number
          local_key?: string | null
          name: string
          type?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          account_number?: string | null
          active?: boolean
          bank_name?: string | null
          color?: string
          created_at?: string
          id?: string
          initial_balance?: number
          local_key?: string | null
          name?: string
          type?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      treasury_denomination_audits: {
        Row: {
          account_key: string
          audit_number: string
          counted_at: string
          counted_by: string | null
          created_at: string
          denominations: NonNullable<Json>
          id: string
          notes: string | null
          status: string
          system_expected_cash: number
          total_actual_cash: number
          updated_at: string
          user_id: string
          variance: number
          variance_reason: string | null
        }
        ComputedFields: never
        Insert: {
          account_key: string
          audit_number: string
          counted_at?: string
          counted_by?: string | null
          created_at?: string
          denominations?: NonNullable<Json>
          id?: string
          notes?: string | null
          status?: string
          system_expected_cash?: number
          total_actual_cash?: number
          updated_at?: string
          user_id: string
          variance?: number
          variance_reason?: string | null
        }
        Update: {
          account_key?: string
          audit_number?: string
          counted_at?: string
          counted_by?: string | null
          created_at?: string
          denominations?: NonNullable<Json>
          id?: string
          notes?: string | null
          status?: string
          system_expected_cash?: number
          total_actual_cash?: number
          updated_at?: string
          user_id?: string
          variance?: number
          variance_reason?: string | null
        }
        Relationships: []
      }
      treasury_manual_transactions: {
        Row: {
          account_key: string
          amount: number
          category: string
          created_at: string
          id: string
          notes: string | null
          payment_method: string | null
          performed_by: string | null
          reference_number: string | null
          title: string
          tx_date: string
          type: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          account_key: string
          amount?: number
          category?: string
          created_at?: string
          id?: string
          notes?: string | null
          payment_method?: string | null
          performed_by?: string | null
          reference_number?: string | null
          title: string
          tx_date?: string
          type: string
          updated_at?: string
          user_id: string
        }
        Update: {
          account_key?: string
          amount?: number
          category?: string
          created_at?: string
          id?: string
          notes?: string | null
          payment_method?: string | null
          performed_by?: string | null
          reference_number?: string | null
          title?: string
          tx_date?: string
          type?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      treasury_transactions: {
        Row: {
          amount: number
          category: string | null
          created_at: string
          description: string | null
          fee: number
          from_account_id: string | null
          id: string
          reference_number: string | null
          to_account_id: string | null
          type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount?: number
          category?: string | null
          created_at?: string
          description?: string | null
          fee?: number
          from_account_id?: string | null
          id?: string
          reference_number?: string | null
          to_account_id?: string | null
          type: string
          user_id: string
        }
        Update: {
          amount?: number
          category?: string | null
          created_at?: string
          description?: string | null
          fee?: number
          from_account_id?: string | null
          id?: string
          reference_number?: string | null
          to_account_id?: string | null
          type?: string
          user_id?: string
        }
        Relationships: []
      }
      treasury_transfers: {
        Row: {
          amount: number
          created_at: string
          fee: number
          fee_recorded_as_expense: boolean
          from_account_key: string
          id: string
          notes: string | null
          performed_by: string | null
          reference_number: string | null
          to_account_key: string
          transfer_date: string
          transfer_number: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount?: number
          created_at?: string
          fee?: number
          fee_recorded_as_expense?: boolean
          from_account_key: string
          id?: string
          notes?: string | null
          performed_by?: string | null
          reference_number?: string | null
          to_account_key: string
          transfer_date?: string
          transfer_number: string
          updated_at?: string
          user_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          fee?: number
          fee_recorded_as_expense?: boolean
          from_account_key?: string
          id?: string
          notes?: string | null
          performed_by?: string | null
          reference_number?: string | null
          to_account_key?: string
          transfer_date?: string
          transfer_number?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      warehouse_items: {
        Row: {
          category: string
          created_at: string
          id: string
          name: string
          notes: string | null
          quantity: number
          sale_price: number
          season: string
          unit_cost: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          category?: string
          created_at?: string
          id?: string
          name: string
          notes?: string | null
          quantity?: number
          sale_price?: number
          season?: string
          unit_cost?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          category?: string
          created_at?: string
          id?: string
          name?: string
          notes?: string | null
          quantity?: number
          sale_price?: number
          season?: string
          unit_cost?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      adjust_stock_atomic: {
        Args: {
          p_delta: number
          p_notes?: string
          p_reason: string
          p_stock_item_id: string
        }
        Returns: number
      }
      apply_customer_balance_adjustment: {
        Args: {
          p_amount: number
          p_customer_id: string
          p_kind?: string
          p_notes?: string
          p_operation_id?: string
          p_reason?: string
        }
        Returns: Json
      }
      archive_purchase: {
        Args: { p_purchase_id: string; p_reason?: string }
        Returns: undefined
      }
      archive_sale_invoice: {
        Args: { p_invoice_id: string; p_reason?: string }
        Returns: undefined
      }
      assert_backup_manager: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      assert_purchase_totals: {
        Args: { p_purchase_id: string }
        Returns: undefined
      }
      assign_storefront_shipment: {
        Args: {
          p_carrier_id: string
          p_invoice_id: string
          p_tracking_number: string
          p_zone_id: string
        }
        Returns: undefined
      }
      cancel_sales_draft: {
        Args: { p_draft_id: string; p_refund?: boolean }
        Returns: undefined
      }
      convert_sales_draft: {
        Args: {
          p_branch_id?: string
          p_cashier_id?: string
          p_discount_amount?: number
          p_discount_pct?: number
          p_down_payment?: number
          p_down_payment_account_id?: string
          p_down_payment_method?: string
          p_down_payment_reference?: string
          p_draft_id: string
          p_external_order_number?: string
          p_first_due_date?: string
          p_invoice_id: string
          p_monthly_installment?: number
          p_notes?: string
          p_paid?: number
          p_shipment?: Json
          p_source?: string
          p_split_cash_amount?: number
          p_split_electronic_amount?: number
          p_split_electronic_method?: string
          p_status?: string
          p_tax_amount?: number
          p_tax_pct?: number
        }
        Returns: string
      }
      courier_update_shipment: {
        Args: {
          p_reason?: string
          p_shipment_id: string
          p_status: string
          p_token: string
        }
        Returns: Json
      }
      create_invoice_shipment: {
        Args: {
          p_carrier_id?: string
          p_invoice_id: string
          p_tracking_number?: string
          p_zone_id?: string
        }
        Returns: {
          actual_delivery_date: string | null
          carrier_id: string | null
          cod_amount: number
          collected_at: string | null
          collection_status: string
          created_at: string | null
          delivered_at: string | null
          delivery_address: string | null
          expected_delivery_date: string | null
          id: string
          invoice_id: string | null
          notes: string | null
          pieces: number
          processing_at: string | null
          recipient_name: string | null
          recipient_phone: string | null
          returned_at: string | null
          settled_at: string | null
          shipped_at: string | null
          shipping_cost: number
          status: Database["public"]["Enums"]["shipment_status"] | null
          status_updated_by: string | null
          tracking_number: string | null
          updated_at: string
          user_id: string | null
          weight_kg: number
          zone_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "shipments"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      create_manual_treasury_transaction: {
        Args: {
          p_account_id: string
          p_amount: number
          p_category?: string
          p_created_at?: string
          p_description?: string
          p_reference_number?: string
          p_transaction_id: string
          p_type: string
        }
        Returns: Json
      }
      create_paper_ledger_share_token: {
        Args: {
          p_customer_id: string
          p_expires_at?: string
          p_max_views?: number
        }
        Returns: string
      }
      create_paper_ledger_share_token_v4: {
        Args: {
          p_customer_id: string
          p_expires_at?: string
          p_max_views?: number
          p_pin?: string
        }
        Returns: Json
      }
      create_payment_voucher: {
        Args: {
          p_account_id?: string
          p_amount?: number
          p_customer_id?: string
          p_description?: string
          p_payment_id?: string
          p_payment_method?: string
          p_supplier_id?: string
          p_type?: string
          p_voucher_date?: string
          p_voucher_id: string
        }
        Returns: Json
      }
      create_sale: {
        Args: {
          p_customer_id: string
          p_discount_amount: number
          p_discount_pct: number
          p_down_payment: number
          p_first_due_date: string
          p_invoice_id?: string
          p_items: Json
          p_monthly_installment: number
          p_notes: string
          p_paid: number
          p_status: string
          p_tax_amount: number
          p_tax_pct: number
          p_total: number
        }
        Returns: string
      }
      create_sale_return:
        | {
            Args: { p_invoice_id: string; p_items: Json; p_reason: string }
            Returns: string
          }
        | {
            Args: {
              p_invoice_id: string
              p_items: Json
              p_reason: string
              p_return_id?: string
            }
            Returns: string
          }
      create_sale_return_with_refund:
        | {
            Args: {
              p_account_id?: string
              p_invoice_id: string
              p_items: Json
              p_payment_method?: string
              p_reason: string
              p_reference_number?: string
            }
            Returns: string
          }
        | {
            Args: {
              p_account_id?: string
              p_invoice_id: string
              p_items: Json
              p_payment_method?: string
              p_reason: string
              p_reference_number?: string
              p_return_id?: string
            }
            Returns: string
          }
      create_sale_with_workflow: {
        Args: {
          p_customer_id: string
          p_discount_amount: number
          p_discount_pct: number
          p_down_payment: number
          p_down_payment_account_id?: string
          p_down_payment_method?: string
          p_down_payment_reference?: string
          p_first_due_date: string
          p_invoice_id: string
          p_items: Json
          p_monthly_installment: number
          p_notes: string
          p_paid: number
          p_shipment?: Json
          p_split_cash_amount?: number
          p_split_electronic_amount?: number
          p_split_electronic_method?: string
          p_status: string
          p_tax_amount: number
          p_tax_pct: number
          p_total: number
        }
        Returns: string
      }
      create_sale_with_workflow_v2: {
        Args: {
          p_branch_id?: string
          p_cashier_id?: string
          p_customer_id: string
          p_discount_amount: number
          p_discount_pct: number
          p_down_payment: number
          p_down_payment_account_id?: string
          p_down_payment_method?: string
          p_down_payment_reference?: string
          p_first_due_date: string
          p_invoice_id: string
          p_items: Json
          p_monthly_installment: number
          p_notes: string
          p_paid: number
          p_shipment?: Json
          p_source?: string
          p_split_cash_amount?: number
          p_split_electronic_amount?: number
          p_split_electronic_method?: string
          p_status: string
          p_tax_amount: number
          p_tax_pct: number
          p_total: number
        }
        Returns: string
      }
      create_sale_with_workflow_v3: {
        Args: {
          p_branch_id?: string
          p_cashier_id?: string
          p_customer_id: string
          p_discount_amount: number
          p_discount_pct: number
          p_down_payment: number
          p_down_payment_account_id?: string
          p_down_payment_method?: string
          p_down_payment_reference?: string
          p_external_order_number?: string
          p_first_due_date: string
          p_invoice_id: string
          p_items: Json
          p_monthly_installment: number
          p_notes: string
          p_paid: number
          p_shipment?: Json
          p_source?: string
          p_split_cash_amount?: number
          p_split_electronic_amount?: number
          p_split_electronic_method?: string
          p_status: string
          p_tax_amount: number
          p_tax_pct: number
          p_total: number
        }
        Returns: string
      }
      create_sale_with_workflow_v4: {
        Args: {
          p_branch_id?: string
          p_cashier_id?: string
          p_customer_id: string
          p_discount_amount: number
          p_discount_pct: number
          p_down_payment: number
          p_down_payment_account_id?: string
          p_down_payment_method?: string
          p_down_payment_reference?: string
          p_external_order_number?: string
          p_first_due_date: string
          p_invoice_date?: string
          p_invoice_id: string
          p_items: Json
          p_monthly_installment: number
          p_notes: string
          p_paid: number
          p_shipment?: Json
          p_source?: string
          p_split_cash_amount?: number
          p_split_electronic_amount?: number
          p_split_electronic_method?: string
          p_status: string
          p_tax_amount: number
          p_tax_pct: number
          p_total: number
        }
        Returns: string
      }
      create_sale_with_workflow_v5: {
        Args: {
          p_branch_id?: string
          p_cashier_id?: string
          p_customer_id: string
          p_discount_amount: number
          p_discount_pct: number
          p_down_payment: number
          p_down_payment_account_id?: string
          p_down_payment_method?: string
          p_down_payment_reference?: string
          p_external_order_number?: string
          p_first_due_date: string
          p_internal_note?: string
          p_invoice_at?: string
          p_invoice_id: string
          p_items: Json
          p_monthly_installment: number
          p_notes: string
          p_paid: number
          p_shipment?: Json
          p_source?: string
          p_split_cash_amount?: number
          p_split_electronic_amount?: number
          p_split_electronic_method?: string
          p_status: string
          p_tax_amount: number
          p_tax_pct: number
          p_total: number
        }
        Returns: string
      }
      create_sales_draft: {
        Args: {
          p_customer_id?: string
          p_deposit?: number
          p_deposit_account_id?: string
          p_deposit_method?: string
          p_deposit_reference?: string
          p_discount_amount?: number
          p_discount_pct?: number
          p_draft_id: string
          p_expires_at?: string
          p_items?: Json
          p_notes?: string
          p_tax_amount?: number
          p_tax_pct?: number
          p_total?: number
        }
        Returns: Json
      }
      create_supplier_return: {
        Args: {
          p_account_id?: string
          p_items: Json
          p_payment_method?: string
          p_purchase_id: string
          p_reason: string
          p_reference_number?: string
          p_return_id?: string
          p_settlement_notes?: string
        }
        Returns: string
      }
      create_treasury_transfer: {
        Args: {
          p_amount: number
          p_created_at?: string
          p_description?: string
          p_fee?: number
          p_from_account_id: string
          p_reference_number?: string
          p_to_account_id: string
          p_transfer_id: string
        }
        Returns: Json
      }
      deduct_stock: { Args: { p_items: Json }; Returns: undefined }
      delete_archived_customer_with_pin: {
        Args: { p_customer_id: string; p_pin: string }
        Returns: boolean
      }
      delete_archived_stock_item_with_pin: {
        Args: { p_pin: string; p_stock_item_id: string }
        Returns: boolean
      }
      delete_archived_supplier_with_pin: {
        Args: { p_pin: string; p_supplier_id: string }
        Returns: undefined
      }
      delete_invoice_payment: { Args: { p_payment_id: string }; Returns: Json }
      delete_invoice_with_stock: {
        Args: { p_invoice_id: string }
        Returns: undefined
      }
      delete_manual_treasury_transaction: {
        Args: { p_transaction_id: string }
        Returns: Json
      }
      delete_purchase_with_inventory: {
        Args: { p_purchase_id: string; p_reason?: string }
        Returns: undefined
      }
      delete_sale_return_with_reversal: {
        Args: { p_return_id: string }
        Returns: undefined
      }
      delete_treasury_transaction: {
        Args: { p_transaction_id: string }
        Returns: Json
      }
      delete_treasury_transfer: {
        Args: { p_transfer_id: string }
        Returns: Json
      }
      ensure_customer_legacy_installment_schedule: {
        Args: {
          p_customer_id: string
          p_first_due_date?: string
          p_monthly_installment: number
        }
        Returns: Json
      }
      expire_sales_drafts: { Args: Record<PropertyKey, never>; Returns: number }
      get_audit_trail_stats: { Args: Record<PropertyKey, never>; Returns: Json }
      get_courier_board: { Args: { p_token: string }; Returns: Json }
      get_customer_account_details: {
        Args: { p_customer_id: string }
        Returns: Json
      }
      get_customer_installment_plan: {
        Args: { p_customer_id: string }
        Returns: Json
      }
      get_customer_paper_ledger: {
        Args: { p_customer_id: string }
        Returns: Json
      }
      get_customer_paper_ledger_summary: {
        Args: {
          p_customer_id: string
          p_from_date?: string
          p_to_date?: string
        }
        Returns: Json
      }
      get_customer_paper_ledger_timeline: {
        Args: { p_customer_id: string }
        Returns: Json
      }
      get_customer_paper_ledger_timeline_page: {
        Args: { p_customer_id: string; p_limit?: number; p_offset?: number }
        Returns: Json
      }
      get_daily_sales_summary: {
        Args: {
          p_customer_id?: string
          p_from: string
          p_to: string
          p_type?: string
        }
        Returns: Json
      }
      get_next_purchase_number: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      get_paper_ledger_share_access_log_v4: {
        Args: { p_customer_id: string }
        Returns: Json
      }
      get_paper_ledger_share_settings: {
        Args: { p_customer_id: string }
        Returns: Json
      }
      get_paper_ledger_share_settings_v4: {
        Args: { p_customer_id: string }
        Returns: Json
      }
      get_paper_ledger_share_token_v4: {
        Args: { p_customer_id: string }
        Returns: Json
      }
      get_payment_financial_audit: {
        Args: {
          p_actor_user_id?: string
          p_date_from?: string
          p_date_to?: string
          p_operation?: string
          p_record_type?: string
        }
        Returns: {
          actor_name: string
          actor_user_id: string
          after_data: Json
          before_data: Json
          created_at: string
          id: string
          operation: string
          reason: string
          record_id: string
          record_type: string
        }[]
      }
      get_payment_voucher_summary: {
        Args: {
          p_account_id?: string
          p_date_from?: string
          p_date_to?: string
          p_payment_method?: string
          p_search?: string
          p_status?: string
          p_type?: string
        }
        Returns: Json
      }
      get_public_paper_ledger_share: {
        Args: { p_token: string }
        Returns: Json
      }
      get_public_paper_ledger_share_by_slug_v4: {
        Args: { p_pin?: string; p_slug: string; p_user_agent?: string }
        Returns: Json
      }
      get_public_paper_ledger_share_v4: {
        Args: { p_pin?: string; p_token: string; p_user_agent?: string }
        Returns: Json
      }
      get_reconciliation_server_snapshot: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_returns_summary: {
        Args: {
          p_actor_id?: string
          p_date_from?: string
          p_date_to?: string
          p_party_id?: string
          p_search?: string
          p_status?: string
          p_type?: string
        }
        Returns: Json
      }
      get_storefront_analytics_summary: {
        Args: { p_from?: string; p_storefront_id: string }
        Returns: Json
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      invoice_store_order_installment:
        | {
            Args: {
              p_down_payment: number
              p_first_due_date: string
              p_monthly_installment: number
              p_order_id: string
            }
            Returns: Json
          }
        | {
            Args: {
              p_down_payment: number
              p_first_due_date: string
              p_installment_count?: number
              p_monthly_installment: number
              p_order_id: string
            }
            Returns: Json
          }
      list_customer_balance_adjustments: {
        Args: { p_customer_id: string }
        Returns: {
          amount: number
          created_at: string
          id: string
          kind: string
          notes: string
          reason: string
          status: string
          void_reason: string
          voided_at: string
        }[]
      }
      no_owner_exists: { Args: Record<PropertyKey, never>; Returns: boolean }
      normalize_payment_method: { Args: { p_method: string }; Returns: string }
      permanently_delete_purchase: {
        Args: { p_purchase_id: string }
        Returns: undefined
      }
      permanently_delete_purchase_with_pin: {
        Args: { p_pin: string; p_purchase_id: string }
        Returns: undefined
      }
      post_purchase_draft: {
        Args: { p_purchase_id: string }
        Returns: undefined
      }
      recalculate_invoice_paid: {
        Args: { p_invoice_id: string }
        Returns: number
      }
      recalculate_stock_average_cost: {
        Args: { p_stock_item_id: string }
        Returns: undefined
      }
      reconcile_settle_shipment: {
        Args: {
          p_amount: number
          p_reference_number?: string
          p_settled_at?: string
          p_shipment_id: string
        }
        Returns: Json
      }
      record_customer_legacy_installment_payment: {
        Args: {
          p_amount?: number
          p_installment_id: string
          p_notes?: string
          p_paid_date?: string
        }
        Returns: Json
      }
      record_customer_legacy_paper_payment:
        | {
            Args: {
              p_amount: number
              p_customer_id: string
              p_notes?: string
              p_operation_id?: string
              p_paid_date: string
            }
            Returns: Json
          }
        | {
            Args: {
              p_amount: number
              p_customer_id: string
              p_items?: Json
              p_notes?: string
              p_operation_id?: string
              p_paid_date: string
            }
            Returns: Json
          }
      record_customer_legacy_paper_payment_with_products: {
        Args: {
          p_amount: number
          p_customer_id: string
          p_items?: Json
          p_notes?: string
          p_operation_id?: string
          p_paid_date: string
        }
        Returns: Json
      }
      record_customer_legacy_paper_payment_with_products_v3: {
        Args: {
          p_amount?: number
          p_customer_id: string
          p_items?: Json
          p_notes?: string
          p_operation_id?: string
          p_paid_date: string
        }
        Returns: Json
      }
      record_invoice_payment: {
        Args: {
          p_account_id?: string
          p_amount: number
          p_invoice_id: string
          p_paid_at?: string
          p_payment_id?: string
          p_payment_method?: string
          p_reference_number?: string
        }
        Returns: Json
      }
      record_invoice_payment_with_voucher: {
        Args: {
          p_account_id?: string
          p_amount: number
          p_customer_id: string
          p_description?: string
          p_invoice_id: string
          p_paid_at?: string
          p_payment_id?: string
          p_payment_method?: string
          p_voucher_id?: string
        }
        Returns: Json
      }
      record_legacy_installment_payment_with_voucher: {
        Args: {
          p_account_id?: string
          p_amount: number
          p_customer_id: string
          p_description?: string
          p_installment_id: string
          p_paid_date?: string
          p_payment_method?: string
          p_voucher_id?: string
        }
        Returns: Json
      }
      record_purchase_payment: {
        Args: {
          p_amount: number
          p_notes?: string
          p_paid_at?: string
          p_payment_method?: string
          p_purchase_id: string
        }
        Returns: string
      }
      record_purchase_with_inventory: {
        Args: {
          p_discount_amount?: number
          p_due_date?: string
          p_items: Json
          p_notes: string
          p_paid_amount?: number
          p_payment_type: string
          p_purchase_date: string
          p_purchase_id?: string
          p_shipping_amount?: number
          p_status?: string
          p_subtotal?: number
          p_supplier_id: string
          p_supplier_invoice_number?: string
          p_tax_amount?: number
          p_total: number
        }
        Returns: string
      }
      record_storefront_event: {
        Args: {
          p_event_name: string
          p_product_id?: string
          p_source?: string
          p_storefront_id: string
        }
        Returns: undefined
      }
      record_supplier_payment_fifo: {
        Args: {
          p_amount: number
          p_notes?: string
          p_paid_at?: string
          p_payment_method?: string
          p_supplier_id: string
        }
        Returns: number
      }
      redeem_storefront_coupon: {
        Args: { p_coupon_id: string; p_order_id: string }
        Returns: number
      }
      replace_invoice_items: {
        Args: { p_invoice_id: string; p_items: Json; p_total: number }
        Returns: undefined
      }
      reserve_invoice_number: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      restore_backup: {
        Args: { p_dry_run?: boolean; p_exported_by?: string; p_tables: Json }
        Returns: Json
      }
      restore_customer_legacy_paper_payment: {
        Args: { p_payment_id: string }
        Returns: Json
      }
      restore_deleted_sale_invoice: {
        Args: { p_invoice_id: string }
        Returns: undefined
      }
      restore_payment_voucher: { Args: { p_voucher_id: string }; Returns: Json }
      restore_purchase_from_trash: {
        Args: { p_purchase_id: string }
        Returns: undefined
      }
      restore_sale_invoice: {
        Args: { p_invoice_id: string }
        Returns: undefined
      }
      reverse_treasury_transaction: {
        Args: {
          p_original_id: string
          p_original_reference: string
          p_reason?: string
          p_reversal_reference: string
          p_user_id: string
        }
        Returns: undefined
      }
      revert_sale_invoice_to_draft: {
        Args: { p_draft_id: string; p_invoice_id: string }
        Returns: Json
      }
      revoke_paper_ledger_share_token_v4: {
        Args: { p_token: string }
        Returns: undefined
      }
      revoke_paper_ledger_share_tokens: {
        Args: { p_customer_id: string }
        Returns: undefined
      }
      search_customers_for_paper_ledger: {
        Args: { p_limit?: number; p_offset?: number; p_query?: string }
        Returns: Json
      }
      search_payment_voucher_ids: {
        Args: { p_search: string }
        Returns: {
          id: string
        }[]
      }
      search_return_ids: {
        Args: { p_search: string }
        Returns: {
          id: string
        }[]
      }
      search_return_ids_filtered: {
        Args: {
          p_actor_id?: string
          p_date_from?: string
          p_date_to?: string
          p_party_id?: string
          p_search?: string
          p_status?: string
          p_type?: string
        }
        Returns: {
          id: string
        }[]
      }
      set_admin_pin: { Args: { _new_pin: string }; Returns: undefined }
      set_manager_pin: { Args: { _new_pin: string }; Returns: undefined }
      set_sale_invoice_date: {
        Args: { p_invoice_date: string; p_invoice_id: string }
        Returns: undefined
      }
      set_sale_invoice_datetime: {
        Args: { p_invoice_at: string; p_invoice_id: string }
        Returns: undefined
      }
      set_sale_invoice_internal_note: {
        Args: { p_internal_note: string; p_invoice_id: string }
        Returns: undefined
      }
      set_sale_invoice_status: {
        Args: { p_invoice_id: string; p_status: string }
        Returns: undefined
      }
      settle_carrier_collections: {
        Args: { p_carrier_id: string }
        Returns: number
      }
      soft_delete_sale_invoice: {
        Args: { p_invoice_id: string; p_reason?: string }
        Returns: undefined
      }
      sync_invoice_payment_treasury: {
        Args: {
          p_account_id: string
          p_amount: number
          p_invoice_id: string
          p_paid_at: string
          p_payment_id: string
          p_payment_method: string
          p_user_id: string
          p_voided?: boolean
        }
        Returns: undefined
      }
      sync_late_shipment_notifications: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      sync_payment_voucher_treasury: {
        Args: {
          p_account_id: string
          p_amount: number
          p_description: string
          p_type: string
          p_user_id: string
          p_voided?: boolean
          p_voucher_date: string
          p_voucher_id: string
        }
        Returns: undefined
      }
      unarchive_purchase: {
        Args: { p_purchase_id: string }
        Returns: undefined
      }
      update_customer_legacy_paper_payment: {
        Args: {
          p_amount?: number
          p_items?: Json
          p_notes?: string
          p_paid_date: string
          p_payment_id: string
        }
        Returns: Json
      }
      update_invoice_payment: {
        Args: { p_amount: number; p_payment_id: string }
        Returns: Json
      }
      update_paper_ledger_share_settings: {
        Args: {
          p_customer_id: string
          p_expires_at: string
          p_max_views: number
        }
        Returns: Json
      }
      update_paper_ledger_share_slug_v4: {
        Args: { p_slug: string; p_token: string }
        Returns: Json
      }
      update_paper_ledger_share_token_v4:
        | {
            Args: {
              p_expires_at?: string
              p_max_views?: number
              p_pin?: string
              p_token: string
            }
            Returns: Json
          }
        | {
            Args: {
              p_expires_at?: string
              p_keep_pin?: boolean
              p_max_views?: number
              p_pin?: string
              p_token: string
            }
            Returns: Json
          }
      update_payment_voucher: {
        Args: {
          p_account_id: string
          p_amount: number
          p_customer_id: string
          p_description: string
          p_payment_method: string
          p_supplier_id: string
          p_type: string
          p_voucher_date: string
          p_voucher_id: string
        }
        Returns: Json
      }
      update_purchase_with_inventory:
        | {
            Args: {
              p_items: Json
              p_notes: string
              p_payment_type: string
              p_purchase_date: string
              p_purchase_id: string
              p_supplier_id: string
              p_total: number
            }
            Returns: undefined
          }
        | {
            Args: {
              p_discount_amount?: number
              p_due_date?: string
              p_items: Json
              p_notes: string
              p_paid_amount?: number
              p_payment_type: string
              p_purchase_date: string
              p_purchase_id: string
              p_shipping_amount?: number
              p_subtotal?: number
              p_supplier_id: string
              p_supplier_invoice_number?: string
              p_tax_amount?: number
              p_total: number
            }
            Returns: undefined
          }
      update_sale_invoice_workflow: {
        Args: {
          p_down_payment: number
          p_first_due_date: string
          p_invoice_id: string
          p_items?: Json
          p_monthly_installment: number
          p_notes: string
          p_status?: string
          p_total: number
        }
        Returns: undefined
      }
      update_sales_draft_items: {
        Args: {
          p_customer_id?: string
          p_deposit?: number
          p_deposit_account_id?: string
          p_deposit_method?: string
          p_deposit_reference?: string
          p_discount_amount?: number
          p_discount_pct?: number
          p_draft_id: string
          p_expires_at?: string
          p_items?: Json
          p_notes?: string
          p_tax_amount?: number
          p_tax_pct?: number
          p_total?: number
        }
        Returns: Json
      }
      update_storefront_shipment_status: {
        Args: {
          p_reason?: string
          p_shipment_id: string
          p_status: Database["public"]["Enums"]["shipment_status"]
        }
        Returns: undefined
      }
      upsert_customer_installment_plan: {
        Args: {
          p_customer_id: string
          p_first_due_date: string
          p_mode?: string
          p_monthly_amount: number
          p_target_months: number
        }
        Returns: Json
      }
      verify_admin_pin: { Args: { _pin: string }; Returns: boolean }
      verify_manager_pin: { Args: { _pin: string }; Returns: boolean }
      void_customer_balance_adjustment: {
        Args: { p_adjustment_id: string; p_reason?: string }
        Returns: Json
      }
      void_customer_legacy_paper_payment: {
        Args: { p_payment_id: string; p_reason?: string }
        Returns: Json
      }
      void_invoice_payment: {
        Args: { p_payment_id: string; p_reason?: string }
        Returns: Json
      }
      void_payment_voucher: {
        Args: { p_reason?: string; p_voucher_id: string }
        Returns: Json
      }
      void_payment_voucher_with_payment: {
        Args: { p_reason?: string; p_voucher_id: string }
        Returns: Json
      }
      void_supplier_return_with_reversal: {
        Args: { p_reason?: string; p_return_id: string }
        Returns: Json
      }
      wipe_user_data: { Args: Record<PropertyKey, never>; Returns: Json }
    }
    Enums: {
      app_role: "owner" | "manager" | "seller"
      shipment_status:
        | "pending"
        | "processing"
        | "shipped"
        | "delivered"
        | "returned"
        | "cancelled"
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
      app_role: ["owner", "manager", "seller"],
      shipment_status: [
        "pending",
        "processing",
        "shipped",
        "delivered",
        "returned",
        "cancelled",
      ],
    },
  },
} as const
