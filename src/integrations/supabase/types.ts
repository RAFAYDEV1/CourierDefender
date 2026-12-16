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
      courier_settlements: {
        Row: {
          adjustment: number
          amount_received: number
          cod_collected: number
          courier_id: string
          created_at: string
          created_by: string | null
          deductions: number
          delivery_fees: number
          id: string
          net_amount: number
          notes: string | null
          parcel_count: number
          period_to: string
          return_fees: number
          settlement_no: string
          status: Database["public"]["Enums"]["payment_status"]
          updated_at: string
        }
        Insert: {
          adjustment?: number
          amount_received?: number
          cod_collected?: number
          courier_id: string
          created_at?: string
          created_by?: string | null
          deductions?: number
          delivery_fees?: number
          id?: string
          net_amount?: number
          notes?: string | null
          parcel_count?: number
          period_to: string
          return_fees?: number
          settlement_no: string
          status?: Database["public"]["Enums"]["payment_status"]
          updated_at?: string
        }
        Update: {
          adjustment?: number
          amount_received?: number
          cod_collected?: number
          courier_id?: string
          created_at?: string
          created_by?: string | null
          deductions?: number
          delivery_fees?: number
          id?: string
          net_amount?: number
          notes?: string | null
          parcel_count?: number
          period_to?: string
          return_fees?: number
          settlement_no?: string
          status?: Database["public"]["Enums"]["payment_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "courier_settlements_courier_id_fkey"
            columns: ["courier_id"]
            isOneToOne: false
            referencedRelation: "couriers"
            referencedColumns: ["id"]
          },
        ]
      }
      couriers: {
        Row: {
          address: string | null
          code: string
          contact_person: string | null
          created_at: string
          email: string | null
          id: string
          name: string
          notes: string | null
          payment_terms: string | null
          phone: string | null
          return_fee: number
          status: Database["public"]["Enums"]["courier_status"]
          updated_at: string
        }
        Insert: {
          address?: string | null
          code: string
          contact_person?: string | null
          created_at?: string
          email?: string | null
          id?: string
          name: string
          notes?: string | null
          payment_terms?: string | null
          phone?: string | null
          return_fee?: number
          status?: Database["public"]["Enums"]["courier_status"]
          updated_at?: string
        }
        Update: {
          address?: string | null
          code?: string
          contact_person?: string | null
          created_at?: string
          email?: string | null
          id?: string
          name?: string
          notes?: string | null
          payment_terms?: string | null
          phone?: string | null
          return_fee?: number
          status?: Database["public"]["Enums"]["courier_status"]
          updated_at?: string
        }
        Relationships: []
      }
      dispatch_batches: {
        Row: {
          batch_no: string
          courier_id: string
          created_at: string
          created_by: string | null
          dispatch_date: string
          id: string
          notes: string | null
          status: string
          updated_at: string
        }
        Insert: {
          batch_no: string
          courier_id: string
          created_at?: string
          created_by?: string | null
          dispatch_date?: string
          id?: string
          notes?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          batch_no?: string
          courier_id?: string
          created_at?: string
          created_by?: string | null
          dispatch_date?: string
          id?: string
          notes?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "dispatch_batches_courier_id_fkey"
            columns: ["courier_id"]
            isOneToOne: false
            referencedRelation: "couriers"
            referencedColumns: ["id"]
          },
        ]
      }
      orders: {
        Row: {
          city: string | null
          created_at: string
          customer_address: string | null
          customer_name: string
          customer_phone: string | null
          id: string
          order_no: string
          total_amount: number
        }
        Insert: {
          city?: string | null
          created_at?: string
          customer_address?: string | null
          customer_name: string
          customer_phone?: string | null
          id?: string
          order_no: string
          total_amount?: number
        }
        Update: {
          city?: string | null
          created_at?: string
          customer_address?: string | null
          customer_name?: string
          customer_phone?: string | null
          id?: string
          order_no?: string
          total_amount?: number
        }
        Relationships: []
      }
      parcel_status_history: {
        Row: {
          changed_by: string | null
          changed_by_name: string | null
          created_at: string
          from_status: Database["public"]["Enums"]["parcel_status"] | null
          id: string
          note: string | null
          parcel_id: string
          to_status: Database["public"]["Enums"]["parcel_status"]
        }
        Insert: {
          changed_by?: string | null
          changed_by_name?: string | null
          created_at?: string
          from_status?: Database["public"]["Enums"]["parcel_status"] | null
          id?: string
          note?: string | null
          parcel_id: string
          to_status: Database["public"]["Enums"]["parcel_status"]
        }
        Update: {
          changed_by?: string | null
          changed_by_name?: string | null
          created_at?: string
          from_status?: Database["public"]["Enums"]["parcel_status"] | null
          id?: string
          note?: string | null
          parcel_id?: string
          to_status?: Database["public"]["Enums"]["parcel_status"]
        }
        Relationships: [
          {
            foreignKeyName: "parcel_status_history_parcel_id_fkey"
            columns: ["parcel_id"]
            isOneToOne: false
            referencedRelation: "parcels"
            referencedColumns: ["id"]
          },
        ]
      }
      parcels: {
        Row: {
          cod_amount: number
          courier_charges: number
          courier_id: string | null
          created_at: string
          delivered_at: string | null
          dispatch_batch_id: string | null
          dispatched_at: string | null
          expected_delivery_date: string | null
          id: string
          item_count: number
          notes: string | null
          order_id: string
          parcel_no: string
          payment_status: Database["public"]["Enums"]["payment_status"]
          return_received_at: string | null
          returned_at: string | null
          settlement_id: string | null
          status: Database["public"]["Enums"]["parcel_status"]
          tracking_number: string | null
          updated_at: string
          weight_kg: number
        }
        Insert: {
          cod_amount?: number
          courier_charges?: number
          courier_id?: string | null
          created_at?: string
          delivered_at?: string | null
          dispatch_batch_id?: string | null
          dispatched_at?: string | null
          expected_delivery_date?: string | null
          id?: string
          item_count?: number
          notes?: string | null
          order_id: string
          parcel_no: string
          payment_status?: Database["public"]["Enums"]["payment_status"]
          return_received_at?: string | null
          returned_at?: string | null
          settlement_id?: string | null
          status?: Database["public"]["Enums"]["parcel_status"]
          tracking_number?: string | null
          updated_at?: string
          weight_kg?: number
        }
        Update: {
          cod_amount?: number
          courier_charges?: number
          courier_id?: string | null
          created_at?: string
          delivered_at?: string | null
          dispatch_batch_id?: string | null
          dispatched_at?: string | null
          expected_delivery_date?: string | null
          id?: string
          item_count?: number
          notes?: string | null
          order_id?: string
          parcel_no?: string
          payment_status?: Database["public"]["Enums"]["payment_status"]
          return_received_at?: string | null
          returned_at?: string | null
          settlement_id?: string | null
          status?: Database["public"]["Enums"]["parcel_status"]
          tracking_number?: string | null
          updated_at?: string
          weight_kg?: number
        }
        Relationships: [
          {
            foreignKeyName: "parcels_courier_id_fkey"
            columns: ["courier_id"]
            isOneToOne: false
            referencedRelation: "couriers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "parcels_dispatch_batch_id_fkey"
            columns: ["dispatch_batch_id"]
            isOneToOne: false
            referencedRelation: "dispatch_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "parcels_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "parcels_settlement_id_fkey"
            columns: ["settlement_id"]
            isOneToOne: false
            referencedRelation: "courier_settlements"
            referencedColumns: ["id"]
          },
        ]
      }
      organizations: {
        Row: { created_at: string; id: string; name: string; parcel_limit: number | null; plan: string }
        Insert: never
        Update: never
        Relationships: []
      }
      audit_log: {
        Row: {
          action: string
          actor: string | null
          actor_name: string | null
          after: Json | null
          at: string
          before: Json | null
          entity: string
          entity_id: string | null
          id: number
          org_id: string | null
        }
        Insert: never
        Update: never
        Relationships: []
      }
      profiles: {
        Row: {
          created_at: string
          email: string | null
          full_name: string | null
          id: string
          org_id: string | null
        }
        Insert: {
          created_at?: string
          email?: string | null
          full_name?: string | null
          id: string
        }
        Update: {
          created_at?: string
          email?: string | null
          full_name?: string | null
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      complaints: {
        Row: {
          category: string
          created_at: string
          created_by: string | null
          created_by_name: string | null
          description: string
          id: string
          parcel_id: string
          resolution: string | null
          resolved_at: string | null
          resolved_by_name: string | null
          status: string
        }
        Insert: never
        Update: never
        Relationships: [
          {
            foreignKeyName: "complaints_parcel_id_fkey"
            columns: ["parcel_id"]
            isOneToOne: false
            referencedRelation: "parcels"
            referencedColumns: ["id"]
          },
        ]
      }
      settlement_payments: {
        Row: {
          amount: number
          created_at: string
          created_by: string | null
          created_by_name: string | null
          id: string
          method: string | null
          paid_on: string
          reference: string | null
          settlement_id: string
        }
        Insert: {
          amount: number
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          id?: string
          method?: string | null
          paid_on?: string
          reference?: string | null
          settlement_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          id?: string
          method?: string | null
          paid_on?: string
          reference?: string | null
          settlement_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "settlement_payments_settlement_id_fkey"
            columns: ["settlement_id"]
            isOneToOne: false
            referencedRelation: "courier_settlements"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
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
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      can_finance: { Args: { _user_id: string }; Returns: boolean }
      can_write: { Args: { _user_id: string }; Returns: boolean }
      change_parcel_status: {
        Args: {
          _note?: string
          _parcel: string
          _to: Database["public"]["Enums"]["parcel_status"]
        }
        Returns: undefined
      }
      courier_payables: {
        Args: never
        Returns: {
          cod_collected: number
          code: string
          courier_id: string
          deductions: number
          delivered_count: number
          delivery_fees: number
          missing_count: number
          name: string
          net_payable: number
          open_settlements: number
          return_count: number
          return_fee: number
          return_fees: number
          settled_outstanding: number
        }[]
      }
      courier_performance: {
        Args: { _from?: string; _to?: string }
        Returns: {
          avg_delivery_days: number
          charges: number
          cod_delivered: number
          code: string
          courier_id: string
          delivered: number
          failed: number
          in_flight: number
          name: string
          outstanding: number
          returned: number
          returns_missing: number
          returns_received: number
          status: Database["public"]["Enums"]["courier_status"]
          total: number
        }[]
      }
      create_order_with_parcel: {
        Args: {
          _customer_name: string
          _phone?: string
          _address?: string
          _city?: string
          _total: number
          _cod: number
          _items: number
          _weight: number
          _notes?: string
        }
        Returns: string
      }
      update_parcel_details: {
        Args: {
          _parcel: string
          _customer_name: string
          _phone?: string
          _address?: string
          _city?: string
          _cod: number
          _items: number
          _weight: number
          _notes?: string
        }
        Returns: undefined
      }
      raise_complaint: { Args: { _parcel: string; _category: string; _description: string }; Returns: string }
      resolve_complaint: { Args: { _id: string; _resolution: string }; Returns: undefined }
      set_tracking_number: { Args: { _parcel: string; _tracking: string }; Returns: undefined }
      set_return_fee: { Args: { _courier: string; _fee: number }; Returns: undefined }
      create_organization: { Args: { _name: string }; Returns: string }
      add_org_member: { Args: { _email: string; _role: Database["public"]["Enums"]["app_role"] }; Returns: undefined }
      remove_org_member: { Args: { _user: string }; Returns: undefined }
      close_dispatch_batch: { Args: { _batch: string }; Returns: undefined }
      set_user_role: { Args: { _user: string; _role: Database["public"]["Enums"]["app_role"] }; Returns: undefined }
      cancel_settlement: { Args: { _settlement: string }; Returns: undefined }
      create_dispatch_batch: {
        Args: {
          _courier: string
          _date?: string
          _notes?: string
          _parcels: string[]
        }
        Returns: string
      }
      create_settlement: {
        Args: {
          _adjustment?: number
          _courier: string
          _notes?: string
          _to: string
        }
        Returns: string
      }
      dashboard_summary: { Args: never; Returns: Json }
      dispatch_batch_list: {
        Args: { _courier?: string; _limit?: number; _offset?: number }
        Returns: Json
      }
      global_search: { Args: { _q: string }; Returns: Json }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      parcel_trends: {
        Args: { _days?: number }
        Returns: {
          day: string
          delivered: number
          dispatched: number
          returned: number
        }[]
      }
      record_settlement_payment: {
        Args: {
          _amount: number
          _date: string
          _method?: string
          _reference?: string
          _settlement: string
        }
        Returns: undefined
      }
      search_parcels: {
        Args: {
          _batch?: string
          _courier?: string
          _from?: string
          _limit?: number
          _offset?: number
          _payment?: Database["public"]["Enums"]["payment_status"][]
          _q?: string
          _statuses?: Database["public"]["Enums"]["parcel_status"][]
          _to?: string
        }
        Returns: Json
      }
      set_settlement_disputed: {
        Args: { _note: string; _settlement: string }
        Returns: undefined
      }
      status_path: {
        Args: { _status: Database["public"]["Enums"]["parcel_status"] }
        Returns: Database["public"]["Enums"]["parcel_status"][]
      }
    }
    Enums: {
      app_role:
        | "super_admin"
        | "operations_manager"
        | "warehouse_staff"
        | "accounts_staff"
        | "viewer"
      courier_status: "active" | "inactive"
      parcel_status:
        | "pending"
        | "ready_for_dispatch"
        | "dispatched"
        | "in_transit"
        | "out_for_delivery"
        | "delivered"
        | "delivery_failed"
        | "returned"
        | "return_in_transit"
        | "return_received"
        | "return_missing"
        | "complaint_raised"
        | "cancelled"
      payment_status: "unpaid" | "partially_paid" | "paid" | "disputed"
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
      app_role: [
        "super_admin",
        "operations_manager",
        "warehouse_staff",
        "accounts_staff",
        "viewer",
      ],
      courier_status: ["active", "inactive"],
      parcel_status: [
        "pending",
        "ready_for_dispatch",
        "dispatched",
        "in_transit",
        "out_for_delivery",
        "delivered",
        "delivery_failed",
        "returned",
        "return_in_transit",
        "return_received",
        "return_missing",
        "complaint_raised",
        "cancelled",
      ],
      payment_status: ["unpaid", "partially_paid", "paid", "disputed"],
    },
  },
} as const
