export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.2";
  };
  public: {
    Tables: {
      api_keys: {
        Row: {
          created_at: string;
          created_by: string;
          id: string;
          name: string;
          prefix: string;
          project_id: string;
          token_hash: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by: string;
          id: string;
          name: string;
          prefix: string;
          project_id: string;
          token_hash: string;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          id?: string;
          name?: string;
          prefix?: string;
          project_id?: string;
          token_hash?: string;
        };
        Relationships: [
          {
            foreignKeyName: "api_keys_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
        ];
      };
      assets: {
        Row: {
          created_at: string;
          creds: string;
          criticality: string;
          env: string;
          id: string;
          name: string;
          owner_id: string;
          parent_id: string | null;
          project_id: string;
          scope: string;
          stack: string;
          type: string;
          url: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          creds?: string;
          criticality?: string;
          env?: string;
          id: string;
          name: string;
          owner_id?: string;
          parent_id?: string | null;
          project_id: string;
          scope?: string;
          stack?: string;
          type?: string;
          url?: string;
        };
        Update: {
          created_at?: string;
          creds?: string;
          criticality?: string;
          env?: string;
          id?: string;
          name?: string;
          owner_id?: string;
          parent_id?: string | null;
          project_id?: string;
          scope?: string;
          stack?: string;
          type?: string;
          url?: string;
        };
        Relationships: [
          {
            foreignKeyName: "assets_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
        ];
      };
      audit: {
        Row: {
          action: string;
          created_at: string;
          id: string;
          item: string;
          project_id: string | null;
          who: string;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          created_at?: string;
          id: string;
          item?: string;
          project_id?: string | null;
          who: string;
        };
        Update: {
          action?: string;
          created_at?: string;
          id?: string;
          item?: string;
          project_id?: string | null;
          who?: string;
        };
        Relationships: [];
      };
      comments: {
        Row: {
          created_at: string;
          id: string;
          project_id: string;
          report_id: string;
          text: string;
          who: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id: string;
          project_id: string;
          report_id: string;
          text: string;
          who: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          project_id?: string;
          report_id?: string;
          text?: string;
          who?: string;
        };
        Relationships: [
          {
            foreignKeyName: "comments_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "comments_report_id_fkey";
            columns: ["report_id"];
            isOneToOne: false;
            referencedRelation: "reports";
            referencedColumns: ["id"];
          },
        ];
      };
      custom_roles: {
        Row: {
          id: string;
          name: string;
          perms: NonNullable<Json>;
          project_id: string;
        };
        ComputedFields: never;
        Insert: {
          id: string;
          name: string;
          perms?: NonNullable<Json>;
          project_id: string;
        };
        Update: {
          id?: string;
          name?: string;
          perms?: NonNullable<Json>;
          project_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "custom_roles_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
        ];
      };
      files: {
        Row: {
          b64: string;
          created_at: string;
          id: string;
          mime: string;
          name: string;
          project_id: string;
          report_id: string;
          size: number;
          uploaded_by: string;
        };
        ComputedFields: never;
        Insert: {
          b64: string;
          created_at?: string;
          id: string;
          mime: string;
          name: string;
          project_id: string;
          report_id: string;
          size: number;
          uploaded_by: string;
        };
        Update: {
          b64?: string;
          created_at?: string;
          id?: string;
          mime?: string;
          name?: string;
          project_id?: string;
          report_id?: string;
          size?: number;
          uploaded_by?: string;
        };
        Relationships: [
          {
            foreignKeyName: "files_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "files_report_id_fkey";
            columns: ["report_id"];
            isOneToOne: false;
            referencedRelation: "reports";
            referencedColumns: ["id"];
          },
        ];
      };
      invites: {
        Row: {
          created_at: string;
          email: string;
          expires_at: string;
          id: string;
          invited_by: string;
          project_id: string;
          role: string;
          status: string;
          token: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          email: string;
          expires_at: string;
          id: string;
          invited_by: string;
          project_id: string;
          role: string;
          status?: string;
          token: string;
        };
        Update: {
          created_at?: string;
          email?: string;
          expires_at?: string;
          id?: string;
          invited_by?: string;
          project_id?: string;
          role?: string;
          status?: string;
          token?: string;
        };
        Relationships: [
          {
            foreignKeyName: "invites_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
        ];
      };
      members: {
        Row: {
          custom_role: string;
          id: string;
          invited_at: string;
          project_id: string;
          role: string;
          status: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          custom_role?: string;
          id: string;
          invited_at?: string;
          project_id: string;
          role: string;
          status?: string;
          user_id: string;
        };
        Update: {
          custom_role?: string;
          id?: string;
          invited_at?: string;
          project_id?: string;
          role?: string;
          status?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "members_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
        ];
      };
      notifications: {
        Row: {
          created_at: string;
          id: string;
          kind: string;
          read: boolean;
          report_id: string | null;
          text: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id: string;
          kind?: string;
          read?: boolean;
          report_id?: string | null;
          text: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          kind?: string;
          read?: boolean;
          report_id?: string | null;
          text?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      profiles: {
        Row: {
          avatar_url: string;
          created_at: string;
          email: string;
          id: string;
          job_role: string;
          name: string;
          onboarded: boolean;
          org: string;
          prefs: NonNullable<Json>;
          skills: string;
          theme: string;
          tz: string;
        };
        ComputedFields: never;
        Insert: {
          avatar_url?: string;
          created_at?: string;
          email?: string;
          id: string;
          job_role?: string;
          name?: string;
          onboarded?: boolean;
          org?: string;
          prefs?: NonNullable<Json>;
          skills?: string;
          theme?: string;
          tz?: string;
        };
        Update: {
          avatar_url?: string;
          created_at?: string;
          email?: string;
          id?: string;
          job_role?: string;
          name?: string;
          onboarded?: boolean;
          org?: string;
          prefs?: NonNullable<Json>;
          skills?: string;
          theme?: string;
          tz?: string;
        };
        Relationships: [];
      };
      projects: {
        Row: {
          created_at: string;
          description: string;
          id: string;
          name: string;
          owner_id: string;
          prefix: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          description?: string;
          id: string;
          name: string;
          owner_id: string;
          prefix?: string;
        };
        Update: {
          created_at?: string;
          description?: string;
          id?: string;
          name?: string;
          owner_id?: string;
          prefix?: string;
        };
        Relationships: [];
      };
      report_history: {
        Row: {
          at: string;
          id: string;
          project_id: string;
          report_id: string;
          status: string;
          who: string;
        };
        ComputedFields: never;
        Insert: {
          at?: string;
          id: string;
          project_id: string;
          report_id: string;
          status: string;
          who: string;
        };
        Update: {
          at?: string;
          id?: string;
          project_id?: string;
          report_id?: string;
          status?: string;
          who?: string;
        };
        Relationships: [
          {
            foreignKeyName: "report_history_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "report_history_report_id_fkey";
            columns: ["report_id"];
            isOneToOne: false;
            referencedRelation: "reports";
            referencedColumns: ["id"];
          },
        ];
      };
      reports: {
        Row: {
          asset_id: string;
          assignee_id: string;
          closed_at: string | null;
          created_at: string;
          cve: string;
          cvss: string;
          cvss_vector: string;
          cvss_version: string;
          cwe: string;
          description: string;
          discovery_date: string | null;
          due_date: string | null;
          endpoint: string;
          fix: Json | null;
          id: string;
          impact: string;
          owasp: string;
          poc: string;
          project_id: string;
          ref_id: string;
          refs: string;
          remediation: string;
          reporter_id: string;
          reval: Json | null;
          seq: number;
          severity: string;
          status: string;
          steps: string;
          tags: string;
          title: string;
          type: string;
        };
        ComputedFields: never;
        Insert: {
          asset_id?: string;
          assignee_id?: string;
          closed_at?: string | null;
          created_at?: string;
          cve?: string;
          cvss?: string;
          cvss_vector?: string;
          cvss_version?: string;
          cwe?: string;
          description?: string;
          discovery_date?: string | null;
          due_date?: string | null;
          endpoint?: string;
          fix?: Json | null;
          id: string;
          impact?: string;
          owasp?: string;
          poc?: string;
          project_id: string;
          ref_id: string;
          refs?: string;
          remediation?: string;
          reporter_id: string;
          reval?: Json | null;
          seq: number;
          severity?: string;
          status?: string;
          steps?: string;
          tags?: string;
          title?: string;
          type?: string;
        };
        Update: {
          asset_id?: string;
          assignee_id?: string;
          closed_at?: string | null;
          created_at?: string;
          cve?: string;
          cvss?: string;
          cvss_vector?: string;
          cvss_version?: string;
          cwe?: string;
          description?: string;
          discovery_date?: string | null;
          due_date?: string | null;
          endpoint?: string;
          fix?: Json | null;
          id?: string;
          impact?: string;
          owasp?: string;
          poc?: string;
          project_id?: string;
          ref_id?: string;
          refs?: string;
          remediation?: string;
          reporter_id?: string;
          reval?: Json | null;
          seq?: number;
          severity?: string;
          status?: string;
          steps?: string;
          tags?: string;
          title?: string;
          type?: string;
        };
        Relationships: [
          {
            foreignKeyName: "reports_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
        ];
      };
      rules: {
        Row: {
          data: NonNullable<Json>;
          project_id: string;
        };
        ComputedFields: never;
        Insert: {
          data: NonNullable<Json>;
          project_id: string;
        };
        Update: {
          data?: NonNullable<Json>;
          project_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "rules_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: true;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
        ];
      };
      sla_log: {
        Row: {
          day: string;
          report_id: string;
        };
        ComputedFields: never;
        Insert: {
          day: string;
          report_id: string;
        };
        Update: {
          day?: string;
          report_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "sla_log_report_id_fkey";
            columns: ["report_id"];
            isOneToOne: false;
            referencedRelation: "reports";
            referencedColumns: ["id"];
          },
        ];
      };
      webhooks: {
        Row: {
          created_at: string;
          created_by: string;
          events: string;
          id: string;
          project_id: string | null;
          url: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by: string;
          events?: string;
          id: string;
          project_id?: string | null;
          url: string;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          events?: string;
          id?: string;
          project_id?: string | null;
          url?: string;
        };
        Relationships: [
          {
            foreignKeyName: "webhooks_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      my_teammate_ids: { Args: Record<PropertyKey, never>; Returns: string[] };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {},
  },
} as const;
