const axios = require("axios");
const FormData = require("form-data");


exports.sendFeeReceiptTemplate = async ({
    to,
    pdfBuffer,
    filename,
    parentName,
    studentName,
    feeMonth,
    amountPaid,
    paymentDate
}) => {

    const token = process.env.WHATSAPP_TOKEN;
    const phoneNumberId = process.env.PHONE_NUMBER_ID;

    if (!token || !phoneNumberId) {
        throw new Error("WhatsApp environment variables are missing");
    }

    // 1. UPLOAD PDF TO META

    const form = new FormData();

    form.append("messaging_product", "whatsapp");
    form.append("type", "application/pdf");

    form.append("file", pdfBuffer, {
        filename,
        contentType: "application/pdf"
    });

    const uploadResponse = await axios.post(
        `https://graph.facebook.com/v26.0/${phoneNumberId}/media`,
        form,
        {
            headers: {
                Authorization: `Bearer ${token}`,
                ...form.getHeaders()
            }
        }
    );

    const mediaId = uploadResponse.data.id;

    if (!mediaId) {
        throw new Error("WhatsApp PDF upload failed");
    }

    // 2. SEND APPROVED TEMPLATE

    const messageResponse = await axios.post(
        `https://graph.facebook.com/v26.0/${phoneNumberId}/messages`,
        {
            messaging_product: "whatsapp",
            to,
            type: "template",

            template: {
                name: "student_fee_receipt",

                language: {
                    code: process.env.WHATSAPP_FEE_TEMPLATE_LANGUAGE || "en"
                },

                components: [
                    {
                        type: "header",
                        parameters: [
                            {
                                type: "document",
                                document: {
                                    id: mediaId,
                                    filename
                                }
                            }
                        ]
                    },
                    {
                        type: "body",
                        parameters: [
                            { type: "text", text: parentName },
                            { type: "text", text: studentName },
                            { type: "text", text: feeMonth },
                            { type: "text", text: String(amountPaid) },
                            { type: "text", text: paymentDate }
                        ]
                    }
                ]
            }
        },
        {
            headers: {
                Authorization: `Bearer ${token}`,
                "Content-Type": "application/json"
            }
        }
    );

    return {
        success: true,
        mediaId,
        messageId: messageResponse.data.messages?.[0]?.id
    };
};
