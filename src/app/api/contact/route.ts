import { NextResponse } from "next/server";
import { Resend } from "resend";

const resend = new Resend(process.env.RESEND_API_KEY);

function detectSpam(params: {
  name: string;
  email: string;
  message: string;
  honeypot1: string;
  honeypot2: string;
  formStartTime: number;
  elapsedSeconds: number;
}): { isSpam: boolean; reason?: string } {
  const { name, email, message, honeypot1, honeypot2, formStartTime, elapsedSeconds } = params;

  // 1. Honeypots: Invisible fields that only automated bots fill
  if (honeypot1.trim() !== "" || honeypot2.trim() !== "") {
    return { isSpam: true, reason: "honeypot_field_filled" };
  }

  // 2. Velocity check: Form submitted with no timer token or in less than 2.5 seconds
  if (formStartTime === 0 || elapsedSeconds < 2.5) {
    return { isSpam: true, reason: `automated_velocity_${elapsedSeconds.toFixed(1)}s` };
  }

  // 3. Cyrillic / non-Latin alphabet detection (standard bot spam vectors for UK businesses)
  if (/[\u0400-\u04FF]/.test(name) || /[\u0400-\u04FF]/.test(message)) {
    return { isSpam: true, reason: "cyrillic_characters" };
  }

  // 4. Random single-token gibberish string as message (e.g. "GsCJbkkrpikxzXGA")
  const trimmedMsg = message.trim();
  if (trimmedMsg.length >= 8 && !trimmedMsg.includes(" ") && !trimmedMsg.includes("\n")) {
    const uppercaseCount = (trimmedMsg.match(/[A-Z]/g) || []).length;
    if (uppercaseCount >= 3) {
      return { isSpam: true, reason: "gibberish_mixedcase_token" };
    }
  }

  // 5. Consonant cluster check (6+ consecutive consonants in message or name, e.g. "bkkrpikxz")
  const consonantClusterRegex = /[bcdfghjklmnpqrstvwxyz]{6,}/i;
  if (consonantClusterRegex.test(trimmedMsg) || consonantClusterRegex.test(name.replace(/\s+/g, ""))) {
    return { isSpam: true, reason: "consonant_cluster_gibberish" };
  }

  // 6. Common spam solicitations
  const spamKeywords = /\b(cryptocurrency|bitcoin|casino|viagra|cialis|poker|slot machine|backlink|guest post outreach)\b/i;
  if (spamKeywords.test(message)) {
    return { isSpam: true, reason: "spam_keyword" };
  }

  return { isSpam: false };
}

export async function POST(request: Request) {
  try {
    const formData = await request.formData();
    
    const name = (formData.get("name") as string) || "Anonymous";
    const company = (formData.get("company") as string) || "Not specified";
    const email = (formData.get("email") as string) || "";
    const phone = (formData.get("phone") as string) || "Not specified";
    const service = (formData.get("service") as string) || "General Inquiry";
    const message = (formData.get("message") as string) || "No message provided";
    const formType = (formData.get("formType") as string) || "Contact Form";

    const honeypot1 = (formData.get("website_hp") as string) || "";
    const honeypot2 = (formData.get("company_fax") as string) || "";
    const formStartTime = Number(formData.get("_formStartTime") || 0);
    const now = Date.now();
    const elapsedSeconds = formStartTime > 0 ? (now - formStartTime) / 1000 : 0;

    if (!email) {
      return NextResponse.json({ error: "Email is required" }, { status: 400 });
    }

    // Run Anti-Spam Checks
    const spamResult = detectSpam({
      name,
      email,
      message,
      honeypot1,
      honeypot2,
      formStartTime,
      elapsedSeconds,
    });

    if (spamResult.isSpam) {
      console.warn(`[Anti-Spam Filter] Blocked bot submission (${spamResult.reason}) from "${name}" <${email}>`);
      // Return fake 200 OK so automated bots do not mutate their attack vector
      return NextResponse.json({ success: true, message: "Inquiry received" });
    }

    // Process attachments
    const attachments: { filename: string; content: Buffer }[] = [];
    const files = formData.getAll("attachments[]") as File[];

    for (const file of files) {
      if (file && file.size > 0 && typeof file.arrayBuffer === "function") {
        const bytes = await file.arrayBuffer();
        attachments.push({
          filename: file.name,
          content: Buffer.from(bytes),
        });
      }
    }

    // Format service label
    const serviceLabels: Record<string, string> = {
      "vehicle-graphics": "Vehicle Graphics & Wrapping",
      "signage": "Commercial & Shopfront Signage",
      "window-films": "Window Films & Manifestation",
      "printing": "Large Format & Printing",
      "exhibitions": "Exhibitions & Display Stands",
      "clothing": "Clothing & Merchandise",
      "design": "Design Studio",
      "other": "Other / Bespoke Request",
    };
    const displayService = serviceLabels[service] || service;

    // 1. Send Notification Email to Sales Team (From: sales@, To: sales@)
    const adminEmail = await resend.emails.send({
      from: "Herts Signs Website <sales@hertssigns.co.uk>",
      to: ["sales@hertssigns.co.uk"],
      replyTo: email,
      subject: `🔔 New ${formType} Inquiry: ${name} (${displayService})`,
      html: `
        <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1c1c1f; max-width: 600px; margin: 0 auto; border: 1px solid #e0e0e0; border-radius: 8px; overflow: hidden;">
          <div style="background-color: #0A0A0B; padding: 24px; text-align: center; border-bottom: 3px solid #E8541E;">
            <h1 style="color: #F5F2EC; margin: 0; font-size: 22px; letter-spacing: 0.5px;">HERTS SIGNS GROUP</h1>
            <p style="color: #E8541E; margin: 6px 0 0 0; font-size: 13px; font-weight: bold; text-transform: uppercase;">New Website Inquiry</p>
          </div>
          
          <div style="padding: 28px; background-color: #ffffff;">
            <h2 style="color: #1c1c1f; margin-top: 0; font-size: 18px; border-bottom: 2px solid #f0f0f0; padding-bottom: 8px;">Customer Information</h2>
            
            <table style="width: 100%; border-collapse: collapse; margin-bottom: 20px;">
              <tr>
                <td style="padding: 8px 0; font-weight: bold; width: 140px; color: #666;">Full Name:</td>
                <td style="padding: 8px 0; color: #111; font-weight: 600;">${name}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; font-weight: bold; color: #666;">Company:</td>
                <td style="padding: 8px 0; color: #111;">${company}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; font-weight: bold; color: #666;">Email:</td>
                <td style="padding: 8px 0;"><a href="mailto:${email}" style="color: #E8541E; text-decoration: none; font-weight: 600;">${email}</a></td>
              </tr>
              <tr>
                <td style="padding: 8px 0; font-weight: bold; color: #666;">Phone:</td>
                <td style="padding: 8px 0;"><a href="tel:${phone}" style="color: #111; text-decoration: none;">${phone}</a></td>
              </tr>
              <tr>
                <td style="padding: 8px 0; font-weight: bold; color: #666;">Requested Service:</td>
                <td style="padding: 8px 0; color: #E8541E; font-weight: bold;">${displayService}</td>
              </tr>
            </table>

            <h2 style="color: #1c1c1f; font-size: 18px; border-bottom: 2px solid #f0f0f0; padding-bottom: 8px; margin-top: 24px;">Project Details & Message</h2>
            <div style="background-color: #f9f9fa; border-left: 4px solid #E8541E; padding: 16px; margin: 12px 0; font-size: 15px; color: #333; white-space: pre-wrap;">${message}</div>

            ${
              attachments.length > 0
                ? `<p style="margin-top: 20px; font-size: 13px; color: #666;">📎 <strong>${attachments.length} file(s) attached</strong> to this email.</p>`
                : ""
            }
          </div>

          <div style="background-color: #f4f4f5; padding: 16px; text-align: center; font-size: 12px; color: #71717a; border-top: 1px solid #e4e4e7;">
            Delivered to sales@hertssigns.co.uk | Sent from <a href="https://www.hertssigns.co.uk" style="color: #E8541E; text-decoration: none;">www.hertssigns.co.uk</a>
          </div>
        </div>
      `,
      attachments: attachments.length > 0 ? attachments : undefined,
    });

    // 2. Send Professional Auto-Confirmation Email to Customer (From: sales@, To: customer)
    try {
      await resend.emails.send({
        from: "Herts Signs Group <sales@hertssigns.co.uk>",
        to: [email],
        subject: `Thank you for contacting Herts Signs Group - Quote Request Received`,
        html: `
          <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1c1c1f; max-width: 600px; margin: 0 auto; border: 1px solid #e0e0e0; border-radius: 8px; overflow: hidden;">
            <div style="background-color: #0A0A0B; padding: 24px; text-align: center; border-bottom: 3px solid #E8541E;">
              <h1 style="color: #F5F2EC; margin: 0; font-size: 22px;">HERTS SIGNS GROUP</h1>
              <p style="color: #E8541E; margin: 6px 0 0 0; font-size: 13px;">EST. 1993 — HERTFORDSHIRE</p>
            </div>
            
            <div style="padding: 28px; background-color: #ffffff;">
              <h2 style="color: #111; margin-top: 0;">Hi ${name},</h2>
              <p style="font-size: 15px; color: #333;">Thank you for contacting Herts Signs Group regarding <strong>${displayService}</strong>.</p>
              
              <p style="font-size: 15px; color: #333;">We have received your project details and our team in Welwyn Garden City is reviewing your specifications. One of our specialists will be in touch shortly with an estimate or to discuss your requirements in detail.</p>
              
              <div style="background-color: #f9f9fa; border: 1px solid #eaeaea; border-radius: 6px; padding: 18px; margin: 24px 0;">
                <h3 style="margin-top: 0; font-size: 14px; text-transform: uppercase; letter-spacing: 0.5px; color: #E8541E;">Need urgent assistance?</h3>
                <p style="margin: 4px 0 0 0; font-size: 14px; color: #444;">
                  Feel free to call our team directly:<br>
                  📞 <strong>Tel:</strong> <a href="tel:01707257575" style="color: #111; text-decoration: none;">01707 257 575</a><br>
                  💬 <strong>WhatsApp:</strong> <a href="https://wa.me/447821349370" style="color: #25D366; text-decoration: none; font-weight: bold;">Chat with us on WhatsApp</a>
                </p>
              </div>

              <p style="font-size: 14px; color: #555; margin-bottom: 0;">Best regards,<br><strong>The Herts Signs Group Team</strong><br><span style="font-size: 12px; color: #888;">6 Blenheim Court, Welwyn Garden City, AL7 1AD</span></p>
            </div>
          </div>
        `,
      });
    } catch (clientEmailErr) {
      console.warn("Could not send customer confirmation email:", clientEmailErr);
    }

    return NextResponse.json({ success: true, data: adminEmail });
  } catch (error: any) {
    console.error("Contact API error:", error);
    return NextResponse.json(
      { error: error?.message || "Failed to send message" },
      { status: 500 }
    );
  }
}
